#include "game.hpp"
#include <deque>
#include <optional>
using namespace sobo;
static Game g(Mode::mobile,1);
static std::vector<float> data;
#define API extern "C" __attribute__((visibility("default")))
static std::vector<float> merges;
static unsigned openingSeed=1;
static int totalScore=0;
struct Snapshot { Game game; int score; unsigned seed; };
static std::optional<Snapshot> snapshot;
static std::deque<Snapshot> checkpoints;
API void keep_run(){snapshot.emplace(Snapshot{g,totalScore,openingSeed});}
API void restore_run(){
 if(!snapshot)return;
 g=std::move(snapshot->game);totalScore=snapshot->score;openingSeed=snapshot->seed;
 snapshot.reset();merges.clear();
}
API int seek_checkpoint(int target,int current){
 for(auto it=checkpoints.rbegin();it!=checkpoints.rend();++it){
  if(it->game.frame>target)continue;
  if(current<=target&&it->game.frame<=current)break;
  g=it->game;totalScore=it->score;merges.clear();
  return g.frame;
 }
 return -1;
}
API void reset(unsigned seed,int mode){
 openingSeed=seed;totalScore=0;merges.clear();g.reset(Mode(mode),seed);
 if(!snapshot)checkpoints.clear();
}
API void step(){
 const int previousMerges=g.merges,previousFrame=g.frame;
 g.step();
 if(g.merges!=previousMerges){
  for(const auto& wave:g.waves){
   if(wave.age!=0)continue;
   totalScore+=wave.value;
   merges.insert(merges.end(),{wave.p.x,wave.p.y,wave.radius,float(wave.value)});
  }
 }
 if(!snapshot&&g.frame!=previousFrame&&g.frame%600==0){
  if(checkpoints.size()==48)checkpoints.pop_front();
  checkpoints.push_back({g,totalScore,openingSeed});
 }
}
API void pull(unsigned id,float x,float y){
 if(const auto* ball=g.find(id)){
  const Vec aim=limit({x,y},1);
  g.camera.push(aim*(-60*tick*(ball->coreMass+ball->skin.size())),ball->center());
  g.camera.vibration+=length(aim)*launchDistance*.02f*tick;
 }
}
API unsigned pick(float x,float y){return g.pick({x,y});}
API int shoot(unsigned id,float x,float y){return g.launch(id,{x,y});}
API int sprint_limit_ticks(){return sprintLimitTicks;}
API int sprint_ticks(){
 if(g.countdown)return -g.countdown;
 const bool lostWithAlarm=g.over && g.bumpers[0].hold>0 && g.bumpers[1].hold>0;
 return std::clamp(g.frame-sprintCountdownTicks-(lostWithAlarm ? 180 : 0),0,sprintLimitTicks);
}
API float* view(float fraction){
 const auto opening=openingMotion(g.frame+fraction,openingSeed);
 data={float(g.blobs.size()),float(totalScore),float(g.won ? 2 : g.over ? 1 : 0),g.danger[0],g.danger[1],g.bumpers[0].displacement,g.bumpers[1].displacement,
 float(g.bumpers[0].hold>0),float(g.bumpers[1].hold>0),g.camera.zoom*opening.zoom,g.camera.angle+opening.angle,
 g.camera.offset.x+g.camera.shake.x,g.camera.offset.y+g.camera.shake.y,float(g.gameOverDelay),80,80,float(merges.size())};
 data.insert(data.end(),merges.begin(),merges.end());merges.clear();
 for(auto& b:g.blobs){
  auto c=b.center();
  data.insert(data.end(),{float(b.id),float(b.value),c.x,c.y,b.labelAngle,float(b.onBar&&!b.entrySide),float(b.skin.size()),float(b.merged),b.flash,b.radius});
  for(size_t i=0;i<b.skin.size();i++){
   auto n=b.skin[i].p;
   for(float ray:{-252.f,-220.f}){
    float dy=n.y-ray;
    if(std::abs(dy)<=nodeRadius)for(int j:{0,1})data[14+j]=std::max(data[14+j],(j?1:-1)*n.x+std::sqrt(nodeRadius*nodeRadius-dy*dy));
   }
   auto d=b.skin[(i+1)%b.skin.size()].p-b.skin[(i+b.skin.size()-1)%b.skin.size()].p;
   auto p=n+unit({d.y,-d.x})*(nodeRadius-2.25f);
   data.insert(data.end(),{p.x,p.y});
  }
 }
 return data.data();
}

using ARGB=uint32_t;
struct Color{ARGB value; ARGB GetValue()const{return value;}};
struct Box{float x,y,w,h;};
struct Canvas{
 ARGB pixels[120*144];
 void digit(ARGB* src,int w,int h,Box){std::copy_n(src,w*h,pixels);}
};
#include "score_field.hpp"
API ARGB* digit(int from,int to,float age,ARGB color){
 static ScoreField font;
 static Canvas canvas;
 font.draw(canvas,from,to,age,0,1,{color});
 return canvas.pixels;
}

