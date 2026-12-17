#include "game.hpp"

#include <limits>
#include <numbers>

namespace sobo {
namespace {
constexpr float pi=std::numbers::pi_v<float>;
constexpr float barY=-236;
constexpr int substeps=4;
constexpr float substep=tick/substeps;
constexpr int valueLimit=1'000'000;

float distanceToSegment(Vec point,Vec a,Vec b) {
    const Vec edge=b-a;
    return length(point-(a+edge*std::clamp(dot(point-a,edge)/dot(edge,edge),0.f,1.f)));
}

bool contains(const Blob& b,Vec p) {
    bool inside=false;
    for (size_t i=0,j=b.skin.size()-1;i<b.skin.size();j=i++) {
        const Vec a=b.skin[i].p, c=b.skin[j].p;
        if ((a.y>p.y)!=(c.y>p.y) && p.x<(c.x-a.x)*(p.y-a.y)/(c.y-a.y)+a.x)
            inside=!inside;
    }
    return inside;
}
}

Vec Blob::center() const {
    Vec sum{};
    for (const Node& n:skin) sum+=n.p;
    return sum/static_cast<float>(skin.size());
}
Vec Blob::velocity() const {
    Vec sum{};
    for (const Node& n:skin) sum+=n.v;
    return sum/static_cast<float>(skin.size());
}
float Blob::signedArea() const {
    double sum=0;
    for (size_t i=0,j=skin.size()-1;i<skin.size();j=i++) {
        const Vec a=skin[j].p,b=skin[i].p;
        sum+=static_cast<double>(a.x)*b.y-static_cast<double>(a.y)*b.x;
    }
    return static_cast<float>(sum*.5);
}

Game::Game(Mode selected,unsigned seed) { reset(selected,seed); }

void Game::reset(Mode selected,unsigned seed) {
    camera={};
    mode=selected;
    rng.seed(mode==Mode::sprint ? 3u : seed);
    blobs.clear();
    points.clear();
    contacts.clear();
    waves.clear();
    danger={};
    bumpers={};
    countdown=mode==Mode::sprint ? sprintCountdownTicks : 0;
    gameOverDelay=0;
    tierMerges={};
    over=won=false;
    merges=launches=peak=frame=spawnDelay=0;
    lastSide=-1;
    blocked=0;
    nextId=1;
    falling=0;
    steerX=0;
    fastDrop=landed=false;
    if (mode==Mode::sobotris || mode==Mode::heave) { replenish(); return; }
    spawn(1,{0,barY},{},true);
}

unsigned Game::spawn(int value,Vec p,Vec velocity,bool onBar) {
    Blob b;
    b.id=nextId++;
    b.value=value;
    b.onBar=onBar;
    const float outerArea=3700*std::pow(1.26f,std::log2(static_cast<float>(value)));
    const float targetRadius=std::sqrt(outerArea/pi)-nodeRadius;
    const int count=std::clamp(static_cast<int>(std::lround(2*pi*targetRadius/restLength)),6,256);
    b.radius=count*restLength/(2*pi);
    b.area=pi*b.radius*b.radius;
    const float outer=b.radius+nodeRadius;
    b.coreMass=std::max(0.1f,pi*outer*outer/350-count);
    b.core={p,velocity,{}};
    b.skin.reserve(count);
    for (int i=0;i<count;++i) {
        const float angle=2*pi*i/count;
        b.skin.push_back({p+Vec{std::cos(angle),std::sin(angle)}*b.radius,velocity,{}});
    }
    blobs.push_back(std::move(b));
    return blobs.back().id;
}

const Blob* Game::find(unsigned id) const {
    const auto it=std::find_if(blobs.begin(),blobs.end(),[id](const Blob& b){return b.id==id;});
    return it==blobs.end() ? nullptr : &*it;
}

unsigned Game::pick(Vec p) const {
    unsigned id=0;
    float best=mode==Mode::heave ? 115*115 : 256*256;
    for (const Blob& b:blobs) {
        if (!b.onBar || b.entrySide) continue;
        if (contains(b,p)) return b.id;
        for (size_t i=0,j=b.skin.size()-1;i<b.skin.size();j=i++) {
            const float d=distanceToSegment(p,b.skin[j].p,b.skin[i].p);
            if (d*d<best) { best=d*d; id=b.id; }
        }
    }
    return id;
}

bool Game::launch(unsigned id,Vec aim) {
    if (over || won || countdown || gameOverDelay) return false;
    for (Blob& b:blobs) {
        if (b.id!=id || !b.onBar || b.entrySide) continue;
        const Vec v=limit(aim,1)*(mode==Mode::heave ? 1000.f : launchSpeed);
        camera.push(limit(aim,1)*(8*(b.coreMass+b.skin.size())),b.center());
        b.onBar=false;
        b.core.v+=v;
        for (Node& n:b.skin) n.v+=v;
        ++launches;
        return true;
    }
    return false;
}

void Game::hardDrop() {
    if (mode!=Mode::sobotris || !falling || over) return;
    for (Blob& b:blobs) {
        if (b.id!=falling) continue;
        float travel=640;
        for (const Node& n:b.skin) {
            const float bottom=320-std::max(0.f,std::abs(n.p.x)-(halfWidth()-64));
            travel=std::min(travel,bottom-nodeRadius-n.p.y);
            for (const Blob& obstacle:blobs) {
                if (obstacle.id==falling) continue;
                for (const Node& p:obstacle.skin) {
                    const float dx=p.p.x-n.p.x, dy=p.p.y-n.p.y;
                    if (dy<0 || std::abs(dx)>=2*nodeRadius) continue;
                    travel=std::min(travel,dy-std::sqrt(4*nodeRadius*nodeRadius-dx*dx));
                }
            }
        }
        const Vec shift{0,std::max(0.f,travel)};
        b.core.p+=shift;
        b.core.v={0,1000};
        for (Node& n:b.skin) { n.p+=shift; n.v={0,1000}; }
        return;
    }
}

int Game::score() const {
    int total=0;
    for (const Blob& b:blobs) if (b.merged) total+=b.value;
    return total;
}
int Game::totalNodes() const {
    int count=0;
    for (const Blob& b:blobs) count+=static_cast<int>(b.skin.size());
    return count;
}

std::array<Vec,6> Game::walls() const {
    const float w=halfWidth();
    return {{{-w,-320},{w,-320},{w,256},{w-64,320},{-w+64,320},{-w,256}}};
}

void Game::forces(Blob& b) {
    const Vec center=b.center();
    const Vec velocity=b.velocity();
    b.core.f=(center-b.core.p)*200+(velocity-b.core.v)*15;
    b.core.f=b.core.f*b.coreMass;
    const Vec compensation=b.core.f/static_cast<float>(b.skin.size());
    Vec acceleration{0,150};
    if (b.id==falling) {
        const float difficulty=1-std::exp2(-frame*tick/60);
        const float speed=fastDrop ? 750 : 10+740*difficulty;
        acceleration={10*(std::clamp((steerX-center.x)/100,-1.f,1.f)*1000-velocity.x),20*(speed-velocity.y)};
    }
    b.core.f+=acceleration*b.coreMass;
    const float pressure=.75f*(b.area-b.signedArea());
    const float rest=b.relaxTicks>=6 ? restLength :
        b.relaxFrom+(restLength-b.relaxFrom)*(static_cast<float>(b.relaxTicks)/6);
    for (size_t i=0;i<b.skin.size();++i) {
        Node& n=b.skin[i];
        const Vec tangent=b.skin[(i+1)%b.skin.size()].p-b.skin[(i+b.skin.size()-1)%b.skin.size()].p;
        const Vec normal=unit({tangent.y,-tangent.x});
        n.f=limit(normal*pressure,8000)-compensation;
        n.f+=acceleration;
        if (b.onBar && mode==Mode::heave && n.p.y>80) n.f-=n.v*14;
        if (b.onBar && mode!=Mode::heave) {
            n.f.y+=140*(barY-n.p.y)-(3+40*b.safetyTime)*n.v.y;
            n.f.x-=1.2f*n.v.x+300*(n.p.x>0 ? 1.f : -1.f);
        }
    }
    for (size_t i=0;i<b.skin.size();++i) {
        Node& a=b.skin[i];
        Node& c=b.skin[(i+1)%b.skin.size()];
        const Vec delta=c.p-a.p;
        const float distance=length(delta);
        if (distance<=rest) continue;
        const Vec axis=delta/distance;
        const float magnitude=std::clamp(2300*(distance-rest)+9*dot(c.v-a.v,axis),-50000.f,50000.f);
        a.f+=axis*magnitude;
        c.f-=axis*magnitude;
    }
}

void Game::wall(Point point,const std::array<Vec,6>& boundary,const std::array<Vec,6>& normals) {
    for (size_t i=0;i<boundary.size();++i) {
        if ((i==1 && blobs[point.blob].entrySide==1) ||
            (i==5 && blobs[point.blob].entrySide==-1)) continue;
        const Vec a=boundary[i];
        const Vec inward=normals[i];
        const float depth=point.r-dot(point.body->p-a,inward);
        if (depth<=0) continue;
        blobs[point.blob].contact=true;
        if (blobs[point.blob].id==falling && inward.y<-.5f) landed=true;
        point.body->p+=inward*depth;
        const float speed=dot(point.body->v,inward);
        if (speed<0) point.body->v-=inward*(1.035f*speed);
    }
}

void Game::collide() {
    for (auto& cell:grid) cell.clear();
    const auto xCell=[](float x){return std::clamp(static_cast<int>((x+512)/36),0,columns-1);};
    const auto yCell=[](float y){return std::clamp(static_cast<int>((y+512)/36),0,rows-1);};
    for (int i=0;i<static_cast<int>(points.size());++i) {
        const Vec p=points[i].body->p;
        grid[yCell(p.y)*columns+xCell(p.x)].push_back(i);
    }
    for (int i=0;i<static_cast<int>(points.size());++i) {
        Point a=points[i];
        const int x=xCell(a.body->p.x), y=yCell(a.body->p.y);
        for (int cy=std::max(0,y-1);cy<=std::min(rows-1,y+1);++cy) {
            for (int cx=std::max(0,x-1);cx<=std::min(columns-1,x+1);++cx) {
                for (const int j:grid[cy*columns+cx]) {
                    if (j<=i) continue;
                    Point b=points[j];
                    const Blob& blobA=blobs[a.blob];
                    const Blob& blobB=blobs[b.blob];
                    if (a.blob==b.blob) {
                        if (a.index<0 || b.index<0) continue;
                        const int gap=std::abs(a.index-b.index);
                        if (gap<=1 || gap>=static_cast<int>(blobA.skin.size())-1) continue;
                    } else if (a.index<0 || b.index<0) {
                        // ExtraMassBall does not collide against foreign skin nodes.
                        continue;
                    }
                    const Vec delta=b.body->p-a.body->p;
                    const float r=a.r+b.r;
                    const float d2=dot(delta,delta);
                    if (d2>=r*r) continue;
                    if(a.blob!=b.blob) blobs[a.blob].contact=blobs[b.blob].contact=true;
                    const float d=std::sqrt(d2);
                    const Vec axis=d>.0001f ? delta/d : Vec{1,0};
                    const float depth=r-d;
                    if (a.blob!=b.blob && ((blobA.id==falling && axis.y>.5f) || (blobB.id==falling && axis.y<-.5f)))
                        landed=true;
                    if (a.blob!=b.blob && blobA.value==blobB.value && blobA.value<valueLimit &&
                        blobA.flash<=0 && blobB.flash<=0) {
                        contacts.push_back({blobA.id,blobB.id,a.index,b.index,depth});
                    }
                    const float mass=a.invMass+b.invMass;
                    const float scale=.54f*std::max(0.f,depth-.05f)/mass;
                    a.body->p-=axis*(scale*a.invMass);
                    b.body->p+=axis*(scale*b.invMass);
                    const float approach=dot(b.body->v-a.body->v,axis);
                    if (approach<0) {
                        const float impulse=-1.04f*approach/mass;
                        a.body->v-=axis*(impulse*a.invMass);
                        b.body->v+=axis*(impulse*b.invMass);
                    }
                }
            }
        }
    }
}

float Game::bumperY() const {
    return -120.f;
}

void Game::collideBumpers() {
    const float y=bumperY();
    for (size_t index=0;index<bumpers.size();++index) {
        Bumper& bumper=bumpers[index];
        const float sign=index==0 ? -1.f : 1.f;
        bumper.velocity+=(-5*bumper.displacement-7*bumper.velocity)*substep;
        bumper.displacement=std::clamp(bumper.displacement+bumper.velocity*substep,0.f,32.f);
        for (const Point& point:points) {
            if (point.index<0) continue;
            const Vec center{sign*(halfWidth()+32+bumper.displacement),y};
            const Vec delta=point.body->p-center;
            const float target=point.r+64;
            const float distance=length(delta);
            if (distance>=target || distance<.001f) continue;
            blobs[point.blob].contact=true;
            const Vec normal=delta/distance;
            const float projected=normal.x*sign;
            const float mass=point.invMass+.1f*projected*projected;
            const float correction=.65f*(target-distance)/mass;
            point.body->p+=normal*(correction*point.invMass);
            bumper.displacement=std::clamp(bumper.displacement-.1f*projected*correction,0.f,32.f);
            const float approach=dot(point.body->v,normal)-projected*bumper.velocity;
            if (approach<0) {
                const float impulse=-approach/mass;
                point.body->v+=normal*(impulse*point.invMass);
                bumper.velocity-=.1f*projected*impulse;
            }
        }
        if (bumper.displacement>=31.68f) bumper.hold=.5f;
        else bumper.hold=std::max(0.f,bumper.hold-substep);
        danger[index]=3*std::pow(bumper.displacement/32,2);
    }
}

void Game::Camera::step(int frame) {
    velocity=(velocity-offset*(150*tick))*(1-12*tick);
    offset=limit(offset+velocity*tick,45);
    angular=(angular-150*angle*tick)*(1-12*tick);
    angle=std::clamp(angle+angular*tick,-.14f,.14f);
    zoomSpeed=(zoomSpeed+100*(1-zoom)*tick)*(1-10*tick);
    zoom=std::clamp(zoom+zoomSpeed*tick,.85f,1.1f);
    vibration=std::min(12.f,vibration*(1-8*tick));
    const float phase=6.2831853f*((unsigned(frame)*2654435761u)>>16)/65536.f;
    shake=Vec{std::cos(phase),std::sin(phase)}*vibration;
}

void Game::step() {
    if (over || won) return;
    ++frame;
    if (!gameOverDelay) camera.step(frame);
    if (countdown) --countdown;
    if (gameOverDelay) {
        if (--gameOverDelay==0) {
            won=mode==Mode::sprint && peak>=sprintGoal;
            over=!won;
        }
        return;
    }
    for (Blob& b:blobs) {
        b.contact=false;
        if (b.entrySide && std::all_of(b.skin.begin(),b.skin.end(),[&](const Node& n){
            return n.p.x*b.entrySide+nodeRadius<halfWidth();
        })) b.entrySide=0;
        b.safetyTime=std::max(0.f,b.safetyTime-tick);
        const float outer=pi*(b.radius+nodeRadius)*(b.radius+nodeRadius);
        const float difference=std::remainder(camera.angle-b.labelAngle,2*pi);
        b.labelSpeed+=100000/outer*difference*tick;
        b.labelSpeed*=1-60000/outer*tick;
        b.labelAngle=std::remainder(b.labelAngle+b.labelSpeed*tick,2*pi);
        b.flash=std::max(0.f,b.flash-tick);
        if (b.relaxTicks<6) ++b.relaxTicks;
    }
    // A trapped skin needs an inward impulse before the regular contact solve.
    blobCenters.clear();
    for (const Blob& b:blobs) blobCenters.push_back(b.center());
    for (size_t i=0;i<blobs.size();++i) {
        Blob& b=blobs[i];
        const Vec c=blobCenters[i];
        for(auto& n:b.skin) n.previous=n.p;
        for (size_t j=0;j<blobs.size();++j) {
            if (i==j) continue;
            const Blob& other=blobs[j];
            const Vec delta=c-blobCenters[j];
            if(dot(delta,delta)>4*(b.radius+other.radius)*(b.radius+other.radius)) continue;
            if(b.radius<other.radius && contains(other,c)){
                const Vec kick=(length(delta)>.001f ? unit(delta) : Vec{1,0})*(200*tick);
                b.core.v+=kick;
                for(auto& n:b.skin)n.v+=kick;
            } else if((frame+b.id)%4==0){
                for(auto& n:b.skin) if(contains(other,n.p)) n.v+=unit(c-n.p)*(800*tick);
            }
        }
    }
    for (Wave& w:waves) {
        w.age+=tick;
        if(w.age>=w.life) continue;
        const float front=w.age*2000+nodeRadius;
        for(auto& b:blobs) {
            if(b.id==w.child || length(b.center()-w.p)>front+b.radius*3) continue;
            for(size_t k=0;k<b.skin.size();++k) {
                auto& n=b.skin[k];
                const Vec delta=n.p-w.p;
                if(dot(delta,delta)>front*front) continue;
                const auto key=(static_cast<unsigned long long>(b.id)<<32)|k;
                if(std::find(w.hit.begin(),w.hit.end(),key)!=w.hit.end()) continue;
                w.hit.push_back(key);
                n.v+=unit(delta)*((w.life-w.age)*100);
            }
        }
    }
    std::erase_if(waves,[](const Wave& w){return w.age>=w.life;});
    const auto boundary=walls();
    std::array<Vec,6> normals;
    for (size_t i=0;i<boundary.size();++i) {
        const Vec edge=boundary[(i+1)%boundary.size()]-boundary[i];
        normals[i]=unit({-edge.y,edge.x});
    }
    landed=false;
    contacts.clear();
    points.clear();
    for (int i=0;i<static_cast<int>(blobs.size());++i) {
        Blob& b=blobs[i];
        for (int j=0;j<static_cast<int>(b.skin.size());++j) points.push_back({&b.skin[j],i,j,nodeRadius,1});
        points.push_back({&b.core,i,-1,16,1/b.coreMass});
    }
    for (int s=0;s<substeps;++s) {
        for (Blob& b:blobs) forces(b);
        for (Point point:points) {
            Node& n=*point.body;
            n.v=limit((n.v+n.f*(substep*point.invMass))*(1-.4f*substep),1450);
            n.p+=n.v*substep;
            wall(point,boundary,normals);
        }
        collide();
        if (classicRules()) collideBumpers();
        for (Point point:points) wall(point,boundary,normals);
    }
    if (landed) falling=0;
    mergeContacts();
    if (falling && !find(falling)) falling=0;
    replenish();
    if (mode==Mode::sprint) {
        won=peak>=sprintGoal;
        over=!won && frame>=sprintCountdownTicks+sprintLimitTicks;
        if (won || over) return;
    }
    if (classicRules() && bumpers[0].hold>0 && bumpers[1].hold>0) gameOverDelay=180;
}

void Game::mergeContacts() {
    // A stable deepest-contact order gives repeatable merge groups.
    std::stable_sort(contacts.begin(),contacts.end(),[](const auto& a,const auto& b){return a.depth>b.depth;});
    const size_t groupSize=mode==Mode::threes ? 3 : 2;
    for (const MergeContact& contact:contacts) {
        const Blob* a=find(contact.a);
        const Blob* b=find(contact.b);
        if (!a || !b) continue;
        std::vector<unsigned> ids{contact.a,contact.b};
        std::vector<MergeContact> links{contact};
        for (const MergeContact& link:contacts) {
            if (ids.size()>=groupSize) break;
            const bool hasA=std::find(ids.begin(),ids.end(),link.a)!=ids.end();
            const bool hasB=std::find(ids.begin(),ids.end(),link.b)!=ids.end();
            if (hasA==hasB) continue;
            const unsigned other=hasA ? link.b : link.a;
            if (!find(other)) continue;
            bool duplicateNode=false;
            for (const auto& old:links) {
                const auto uses=[&](unsigned id,int node) {
                    return (old.a==id && old.nodeA==node) || (old.b==id && old.nodeB==node);
                };
                duplicateNode|=uses(link.a,link.nodeA)||uses(link.b,link.nodeB);
            }
            if (duplicateNode) continue;
            ids.push_back(other);
            links.push_back(link);
        }
        if (ids.size()==groupSize) merge(ids,links);
    }
}

bool Game::merge(const std::vector<unsigned>& ids,const std::vector<MergeContact>& links) {
    const int beforeMerge=score();
    std::vector<Node> seam;
    Vec corePosition{},coreVelocity{};
    bool onBar=false;
    int value=0;
    size_t maxSteps=0;
    for (const unsigned id:ids) {
        const Blob& b=*find(id);
        corePosition+=b.core.p;
        coreVelocity+=b.core.v;
        onBar|=b.onBar;
        value+=b.value;
        maxSteps+=b.skin.size();
    }
    corePosition=corePosition/static_cast<float>(ids.size());
    coreVelocity=coreVelocity/static_cast<float>(ids.size());

    struct Cursor {
        unsigned id;
        int index;
        bool operator==(const Cursor&) const=default;
    };
    const auto advance=[&](Cursor c) {
        c.index=(c.index+1)%static_cast<int>(find(c.id)->skin.size());
        for (size_t attempt=0;attempt<links.size();++attempt) {
            bool jumped=false;
            for (const auto& link:links) {
                if (c==Cursor{link.a,link.nodeA}) { c={link.b,link.nodeB}; jumped=true; break; }
                if (c==Cursor{link.b,link.nodeB}) { c={link.a,link.nodeA}; jumped=true; break; }
            }
            if (!jumped) break;
            c.index=(c.index+1)%static_cast<int>(find(c.id)->skin.size());
        }
        return c;
    };
    const Cursor start=advance({links[0].a,links[0].nodeA});
    Cursor cursor=start;
    do {
        seam.push_back(find(cursor.id)->skin[cursor.index]);
        cursor=advance(cursor);
    } while (cursor!=start && seam.size()<=maxSteps);
    const Vec contactPosition=(find(links[0].a)->skin[links[0].nodeA].p+
                               find(links[0].b)->skin[links[0].nodeB].p)*.5f;
    const float waveRadius=find(links[0].a)->radius+nodeRadius;
    std::vector<float> arc{0};
    float area=0;
    for (size_t i=0;i<seam.size();++i) {
        const Vec a=seam[i].p,b=seam[(i+1)%seam.size()].p;
        arc.push_back(arc.back()+length(b-a));
        area+=cross(a,b);
    }

    std::erase_if(blobs,[&](const Blob& b){return std::find(ids.begin(),ids.end(),b.id)!=ids.end();});
    spawn(value,corePosition,coreVelocity,onBar);
    Blob& out=blobs.back();
    if (cursor==start && seam.size()>3 && arc.back()>1 && area>out.area*.5f) {
        size_t segment=0;
        for (size_t i=0;i<out.skin.size();++i) {
            const float distance=arc.back()*static_cast<float>(i)/static_cast<float>(out.skin.size());
            while (segment+2<arc.size() && arc[segment+1]<=distance) ++segment;
            const Node& a=seam[segment];
            const Node& b=seam[(segment+1)%seam.size()];
            const float t=(distance-arc[segment])/std::max(.0001f,arc[segment+1]-arc[segment]);
            out.skin[i]={mix(a.p,b.p,t),mix(a.v,b.v,t),{}};
        }
        out.relaxTicks=0;
        out.relaxFrom=std::clamp(arc.back()/static_cast<float>(out.skin.size()),restLength,2*restLength);
    }
    out.merged=true;
    out.labelAngle=camera.angle;
    out.labelSpeed=((out.id*2654435761u)^(unsigned(frame)*2246822519u))>>31 ? 50.f : -50.f;
    const float life=pi*waveRadius*waveRadius/20000;
    camera.zoomSpeed-=life*.3f;
    camera.push(unit(camera.offset-contactPosition)*(life*300));
    camera.vibration+=pi*(out.radius+nodeRadius)*(out.radius+nodeRadius)*.0001f;
    const float radius=out.radius+nodeRadius;
    out.flash=std::log(100.f)*pi*radius*radius/60000.f;
    if (mode==Mode::sobotris && value==512) blobs.pop_back();
    ++merges;
    peak=std::max(peak,value);
    for (size_t i=1,tier=mode==Mode::threes ? 3u : 2u;i<tierMerges.size();++i,tier*=mode==Mode::threes ? 3u : 2u)
        if (value==static_cast<int>(tier)) ++tierMerges[i];
    waves.push_back({contactPosition,0,waveRadius,score()-beforeMerge,value,nextId-1,ids[0],ids[1],life,{}});
    return true;
}

int Game::nextValue(int exclude,int second,bool safety) {
    const int base=mode==Mode::threes ? 3 : 2;
    std::array<int,7> available{};
    int count=0;
    const int maximum=mode==Mode::mobile ? 32 : 125;
    for (int i=0,tier=1;tier<=maximum/(safety ? base : 1);++i,tier*=base)
        if (tier!=exclude && tier!=second && (mode==Mode::sprint || tierMerges[i]>=i*(i+1)/2)) available[count++]=tier;
    if (!count) return 0;
    return available[std::uniform_int_distribution<int>(0,count-1)(rng)];
}

void Game::replenish() {
    if (mode==Mode::sobotris) {
        if (falling) return;
        for (const Blob& b:blobs) {
            if (b.center().y<-225 && std::abs(b.center().x)<b.radius+38) { over=true; return; }
        }
        falling=spawn(nextValue(),{0,-276},{0,10});
        return;
    }
    if (mode==Mode::heave) {
        if (++spawnDelay<100 && !blobs.empty()) return;
        for (int tries=0;tries<12;++tries) {
            const Vec p{std::uniform_real_distribution<float>(-220,220)(rng),-275};
            bool free=true;
            for (const Blob& b:blobs) if (length(p-b.center())<b.radius+62) free=false;
            if (free && blobs.size()<128) {
                spawn(nextValue(),p,{0,100},true);
                spawnDelay=0;
                blocked=0;
                return;
            }
        }
        blocked+=tick;
        if (blocked>=3) over=true;
        return;
    }
    if (spawnDelay>0 && --spawnDelay>0) return;
    bool freeSide=false;
    for (int side:{-lastSide,lastSide}) {
        bool occupied=false;
        int exclude[2]{};
        float nearest[2]{1e6f,1e6f};
        for (const Blob& b:blobs) {
            if (b.entrySide==side) { occupied=true; break; }
            for (const Node& n:b.skin) {
                for (int k=0;k<2;++k) {
                    const float dy=n.p.y-(barY+(k ? 16 : -16));
                    if (std::abs(dy)>nodeRadius) continue;
                    const float gap=halfWidth()+64-side*n.p.x-std::sqrt(nodeRadius*nodeRadius-dy*dy);
                    if (gap<halfWidth()-16) { occupied=true; break; }
                    if (gap<nearest[k]) { nearest[k]=gap; exclude[k]=b.value; }
                }
                if (occupied) break;
            }
            if (occupied) break;
        }
        if (occupied) continue;
        freeSide=true;
        const int value=nextValue(exclude[0],exclude[1]);
        if (!value) continue;
        spawn(value,{side*(halfWidth()+64),barY},{-400.f*side,0},true);
        blobs.back().entrySide=lastSide=side;
        spawnDelay=2;
        blocked=0;
        return;
    }
    if (freeSide || std::any_of(blobs.begin(),blobs.end(),[](const Blob& b){return b.onBar;})) {
        blocked=0;
    } else if ((blocked+=tick)>=3) {
        spawn(nextValue(0,0,true),{0,-280},{},true);
        blobs.back().safetyTime=1;
        blocked=0;
    }
}
}
