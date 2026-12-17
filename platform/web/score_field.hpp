#pragma once
struct ScoreField {
    static constexpr int W=120,H=144;
    float field[11][W*H]{};
    ScoreField() {
        for(auto& d:field) std::fill_n(d,W*H,100.f);
        auto segment=[&](int digit,float x,float y,float u,float v) {
            const Vec a{x,y},d{u-x,v-y};
            for(int j=0;j<H;++j) for(int i=0;i<W;++i){
                Vec q{(i+.5f)/12+3,(j+.5f)/12+1};
                const Vec nearest=a+d*std::clamp(dot(q-a,d)/std::max(.000001f,dot(d,d)),0.f,1.f);
                auto& dst=field[digit][j*W+i];
                dst=std::min(dst,length(q-nearest));
            }
        };
        auto arc=[&](int digit,float x,float y,float r,int part){
            for(int k=0;k<12;++k){
                float a=(part+k/12.f)*1.5707963f,b=a+1.5707963f/12;
                segment(digit,x+r*std::cos(a),y+r*std::sin(a),x+r*std::cos(b),y+r*std::sin(b));
            }
        };
        segment(0,6,11,10,11);
        segment(0,6,3,10,3);
        segment(0,5,4,5,10);
        segment(0,11,4,11,10);
        arc(0,6,4,1,2);
        arc(0,10,4,1,3);
        arc(0,10,10,1,0);
        arc(0,6,10,1,1);
        segment(1,5,11,11,11);
        segment(1,6.5,3,6.5,3);
        segment(1,9,3,6.5,3);
        segment(1,9,3,9,11);
        segment(1,9,3,9,3);
        segment(2,5,11,11,11);
        segment(2,5,11,5,8);
        segment(2,6,7,10,7);
        segment(2,11,6,11,4);
        segment(2,5,3,10,3);
        arc(2,10,4,1,3);
        arc(2,6,8,1,2);
        arc(2,10,6,1,0);
        segment(3,5,11,10,11);
        segment(3,10,3,5,3);
        segment(3,7,7,10,7);
        segment(3,11,4,11,6);
        segment(3,11,8,11,10);
        arc(3,10,6,1,0);
        arc(3,10,8,1,3);
        arc(3,10,4,1,3);
        arc(3,10,10,1,0);
        segment(4,5,3,5,6);
        segment(4,6,7,11,7);
        segment(4,11,11,11,7);
        segment(4,11,7,11,3);
        arc(4,6,6,1,1);
        segment(5,10,11,5,11);
        segment(5,11,10,11,8);
        segment(5,10,7,5,7);
        segment(5,5,7,5,3);
        segment(5,11,3,5,3);
        arc(5,10,8,1,3);
        arc(5,10,10,1,0);
        segment(6,10,11,6,11);
        segment(6,11,10,11,8);
        segment(6,10,7,5,7);
        segment(6,5,7,5,4);
        segment(6,11,3,6,3);
        segment(6,5,7,5,10);
        arc(6,10,8,1,3);
        arc(6,10,10,1,0);
        arc(6,6,4,1,2);
        arc(6,6,10,1,1);
        segment(7,11,7,11,4);
        segment(7,5,3,10,3);
        segment(7,11,7,11,11);
        arc(7,10,4,1,3);
        segment(8,6,11,10,11);
        segment(8,11,10,11,8);
        segment(8,5,8,5,10);
        segment(8,6,3,10,3);
        segment(8,5,4,5,6);
        segment(8,11,6,11,4);
        segment(8,6,7,10,7);
        arc(8,6,4,1,2);
        arc(8,10,4,1,3);
        arc(8,10,10,1,0);
        arc(8,6,10,1,1);
        arc(8,6,8,1,2);
        arc(8,10,8,1,3);
        arc(8,6,6,1,1);
        arc(8,10,6,1,0);
        segment(9,11,11,11,7);
        segment(9,6,3,10,3);
        segment(9,5,4,5,6);
        segment(9,11,7,11,4);
        segment(9,6,7,11,7);
        arc(9,6,4,1,2);
        arc(9,10,4,1,3);
        arc(9,6,6,1,1);
        segment(10,8,7,8,7);
    }
    void draw(Canvas& g,int from,int to,float age,float x,float scale,Color color) const {
        float t=std::clamp(age/.3f,0.f,1.f);
        t=from==10 ? 1-(1-t)*(1-t)*(1-t) : t*t*(3-2*t);
        const float pulse=std::max(0.f,1-age/.4f);
        std::array<ARGB,W*H> pixels;
        for(int i=0;i<W*H;++i) {
            float distance=(field[from][i]+(from==10 ? .7f : 0.f))*(1-t)+field[to][i]*t;
            const auto alpha=unsigned(255*std::clamp((1+.35f*pulse*pulse-distance)*10+.5f,0.f,1.f));
            pixels[i]=(alpha<<24)|(color.GetValue()&0xffffff);
        }
        g.digit(pixels.data(),W,H,{x-5*scale,-6*scale,10*scale,12*scale});
    }
};
