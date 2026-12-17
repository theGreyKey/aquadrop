#pragma once

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <random>
#include <vector>

namespace sobo {
constexpr float tick = 1.0f / 60;
struct OpeningMotion {
    float zoom{1.f};
    float angle{};
};

inline OpeningMotion openingMotion(float frame, unsigned seed) {
    const float time = frame * tick;
    if (time >= 1.5f) return {};
    const float fade = std::clamp((1.5f - time) / .25f, 0.f, 1.f);
    const float weight = fade * fade * (3.f - 2.f * fade);
    const float zoomPhase = std::sqrt(75.f) * time;
    const float rotationFrequency = std::sqrt(114.f);
    const float rotation = 20.f * std::exp(-6.f * time) *
        std::sin(rotationFrequency * time) / rotationFrequency;
    return {
        1.f + weight * 2.f * std::exp(-5.f * time) *
            (std::cos(zoomPhase) + std::sin(zoomPhase) / std::sqrt(3.f)),
        weight * (seed & 1 ? rotation : -rotation)
    };
}

constexpr float nodeRadius = 12;
constexpr float restLength = 16;
constexpr float launchDistance = 220;
constexpr float launchSpeed = 850;
constexpr int sprintGoal = 4096;
constexpr int sprintCountdownTicks = 3 * 60;
constexpr int sprintLimitTicks = 10 * 60 * 60;

struct Vec {
    float x{}, y{};
    Vec operator+(Vec b) const { return {x+b.x,y+b.y}; }
    Vec operator-(Vec b) const { return {x-b.x,y-b.y}; }
    Vec operator*(float f) const { return {x*f,y*f}; }
    Vec operator/(float f) const { return *this*(1/f); }
    Vec& operator+=(Vec b) { return *this=*this+b; }
    Vec& operator-=(Vec b) { return *this=*this-b; }
};
inline float dot(Vec a, Vec b) { return a.x*b.x+a.y*b.y; }
inline float cross(Vec a, Vec b) { return a.x*b.y-a.y*b.x; }
inline float length(Vec a) { return std::sqrt(dot(a,a)); }
inline Vec unit(Vec a) { float n=length(a); return n>0.00001f ? a/n : Vec{}; }
inline Vec limit(Vec a,float max) { float n=dot(a,a); return n>max*max ? a*(max/std::sqrt(n)) : a; }
inline Vec mix(Vec a, Vec b, float t) { return a+(b-a)*t; }

enum class Mode { classic, mobile, threes, sprint, sobotris, heave };
struct Node { Vec p,v,f; Vec previous{}; };
struct Blob {
    unsigned id{};
    int value{};
    float radius{}, area{}, coreMass{}, flash{}, relaxFrom{restLength};
    unsigned relaxTicks{6};
    bool onBar{}, merged{};
    float safetyTime{}, labelAngle{}, labelSpeed{};
    int entrySide{};
    bool contact{};
    Node core;
    std::vector<Node> skin;
    Vec center() const;
    Vec velocity() const;
    float signedArea() const;
};
struct Wave { Vec p; float age{}, radius{}; int gain{},value{}; unsigned child{},first{},second{}; float life{}; std::vector<unsigned long long> hit; };
struct MergeContact { unsigned a,b; int nodeA,nodeB; float depth; };

class Game {
public:
    explicit Game(Mode mode=Mode::classic, unsigned seed=1);
    void reset(Mode mode, unsigned seed);
    void step();
    unsigned spawn(int value, Vec p, Vec velocity={}, bool onBar=false);
    bool launch(unsigned id, Vec aim);
    unsigned pick(Vec p) const;
    void hardDrop();
    float steerX{};
    bool fastDrop{};
    unsigned falling{};
    const Blob* find(unsigned id) const;
    int score() const;
    int totalNodes() const;
    float halfWidth() const { return mode==Mode::mobile ? 224.f : mode==Mode::sobotris ? 256.f : 296.f; }
    std::array<Vec,6> walls() const;
    struct Camera {
        Vec offset{}, velocity{}, shake{};
        float angle{}, angular{}, zoom{1}, zoomSpeed{}, vibration{};
        void push(Vec force, Vec position={}) {
            velocity+=force;
            angular+=cross(position,force)*.00001f;
        }
        Vec local(Vec screen) const {
            Vec v=screen/zoom;
            return offset+shake+Vec{v.x*std::cos(angle)-v.y*std::sin(angle),
                v.x*std::sin(angle)+v.y*std::cos(angle)};
        }
        void step(int frame);
    } camera;
    Mode mode;
    std::vector<Blob> blobs;
    std::vector<Wave> waves;
    int merges{}, launches{}, peak{}, frame{};
    bool over{}, won{};
    std::array<float,2> danger{};
    struct Bumper {
        float displacement{}, velocity{}, hold{};
    };
    std::array<Bumper,2> bumpers{};
    int countdown{}, gameOverDelay{};
    bool classicRules() const { return mode!=Mode::sobotris && mode!=Mode::heave; }
    float bumperY() const;

private:
    struct Point { Node* body; int blob,index; float r,invMass; };
    static constexpr int columns=32, rows=30;
    std::array<std::vector<int>,columns*rows> grid;
    std::vector<Point> points;
    std::vector<Vec> blobCenters;
    std::vector<MergeContact> contacts;
    std::mt19937 rng;
    unsigned nextId{1};
    int spawnDelay{}, lastSide{-1};
    float blocked{};
    std::array<int,7> tierMerges{};
    bool landed{};
    int nextValue(int exclude=0,int second=0,bool safety=false);
    void replenish();
    void forces(Blob& b);
    void collide();
    void collideBumpers();
    void wall(Point point, const std::array<Vec,6>& boundary, const std::array<Vec,6>& normals);
    void mergeContacts();
    bool merge(const std::vector<unsigned>& ids, const std::vector<MergeContact>& links);
};
}


