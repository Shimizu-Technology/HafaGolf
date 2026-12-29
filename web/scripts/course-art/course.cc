// Draws the course illustrations used by the public theme packs and the platform home.
// The course is invented: it is not a picture or a plan of any real one.
//
//   clang++ -O3 -std=c++17 -ffast-math course.cc -o /tmp/course
//   /tmp/course <shot> <width> <height> <samples> <out.ppm> [points.json]
//
// Shots: routing, routing-tall, hole (straight down), horizon. `points.json` gets the projected tees and greens.
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <thread>
#include <vector>
using namespace std;

struct V { float x, y, z; };
static V operator+(V a, V b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
static V operator-(V a, V b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
static V operator*(V a, float s) { return {a.x * s, a.y * s, a.z * s}; }
static V operator*(V a, V b) { return {a.x * b.x, a.y * b.y, a.z * b.z}; }
static float dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static V cross(V a, V b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
static V norm(V a) { return a * (1.f / sqrtf(dot(a, a))); }
static V mix(V a, V b, float t) { return a * (1 - t) + b * t; }
static float mixf(float a, float b, float t) { return a + (b - a) * t; }
static float sat(float x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
static float ss(float a, float b, float x) { float t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); }
static V hex(uint32_t c) {
  auto f = [](float u) { u /= 255; return u <= .04045f ? u / 12.92f : powf((u + .055f) / 1.055f, 2.4f); };
  return {f((c >> 16) & 255), f((c >> 8) & 255), f(c & 255)};
}
static uint32_t h32(uint32_t x) { x ^= x >> 16; x *= 0x7feb352d; x ^= x >> 15; x *= 0x846ca68b; x ^= x >> 16; return x; }
static float hash2(int x, int y, int s = 0) { return (h32((uint32_t)x * 73856093u ^ (uint32_t)y * 19349663u ^ (uint32_t)s * 83492791u) & 0xffffff) / 16777216.f; }
static float vn(float x, float y, int s = 0) {
  int ix = (int)floorf(x), iy = (int)floorf(y); float fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  return mixf(mixf(hash2(ix, iy, s), hash2(ix + 1, iy, s), fx), mixf(hash2(ix, iy + 1, s), hash2(ix + 1, iy + 1, s), fx), fy);
}
static float fbm(float x, float y, int o = 5, int s = 0) {
  float a = .5f, r = 0; for (int i = 0; i < o; i++) { r += a * vn(x, y, s + i); float nx = 1.6f * x + 1.2f * y, ny = -1.2f * x + 1.6f * y; x = nx; y = ny; a *= .5f; } return r;
}
struct P { float x, y; };
static float segd(P p, P a, P b, float& t) {
  float dx = b.x - a.x, dy = b.y - a.y; t = sat(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy));
  return hypotf(p.x - a.x - dx * t, p.y - a.y - dy * t);
}

// ---- the course ----
struct Hole { vector<P> c; vector<P> path; float len; };
static vector<Hole> holes;
static vector<P> coastLine;
static const float X0 = -500, Z0 = -500, X1 = 1900, Z1 = 1500, G = .5f;
static int W, H;
static vector<float> HT;       // height
static vector<uint8_t> MT;     // material
static vector<float> AUX;      // material detail
enum { ROUGH, FAIR, GREEN, SAND, TEE, TREE, PATH, SEA, BEACH, ROOF, POND, FRINGE };

static vector<P> smooth(const vector<P>& c, int n = 14) {
  vector<P> r; int m = c.size();
  for (int i = 0; i + 1 < m; i++) {
    P p0 = c[max(0, i - 1)], p1 = c[i], p2 = c[i + 1], p3 = c[min(m - 1, i + 2)];
    for (int k = 0; k < n; k++) {
      float t = k / (float)n, t2 = t * t, t3 = t2 * t;
      auto f = [&](float a, float b, float c, float d) { return .5f * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3); };
      r.push_back({f(p0.x, p1.x, p2.x, p3.x), f(p0.y, p1.y, p2.y, p3.y)});
    }
  }
  r.push_back(c.back()); return r;
}
static float polySigned(const vector<P>& poly, P p) { // <0 inside
  float d = 1e9; bool in = false; float t;
  for (size_t i = 0, j = poly.size() - 1; i < poly.size(); j = i++) {
    P a = poly[i], b = poly[j]; d = min(d, segd(p, a, b, t));
    if (((a.y > p.y) != (b.y > p.y)) && (p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x)) in = !in;
  }
  return in ? -d : d;
}

static void build() {
  vector<vector<P>> c = {
    {{640, 520}, {510, 505}, {360, 470}}, {{320, 425}, {180, 400}, {80, 470}}, {{70, 535}, {110, 660}},
    {{150, 700}, {330, 745}, {520, 700}}, {{545, 640}, {400, 600}, {230, 615}}, {{200, 545}, {330, 540}, {480, 565}},
    {{500, 420}, {350, 345}, {190, 325}}, {{120, 325}, {62, 200}, {120, 85}}, {{170, 65}, {380, 55}, {560, 150}, {645, 430}},
    {{740, 470}, {810, 330}, {780, 180}}, {{800, 90}, {960, 60}, {1120, 95}}, {{1160, 140}, {1010, 200}, {870, 235}},
    {{865, 330}, {1010, 375}, {1170, 325}}, {{1200, 225}, {1320, 160}}, {{1345, 215}, {1345, 390}, {1295, 545}},
    {{1275, 590}, {1118, 700}}, {{1075, 670}, {1060, 530}, {935, 440}}, {{880, 495}, {905, 620}, {775, 665}}};
  for (auto& h : c) { Hole o; o.c = h; o.path = smooth(h); o.len = 0; for (size_t i = 1; i < o.path.size(); i++) o.len += hypotf(o.path[i].x - o.path[i - 1].x, o.path[i].y - o.path[i - 1].y); holes.push_back(o); }
  vector<P> edge = {{-900, 640}, {-300, 690}, {-60, 715}, {40, 735}, {160, 790}, {330, 815}, {500, 785}, {600, 745}, {700, 750}, {820, 772}, {950, 745}, {1060, 755}, {1150, 758}, {1178, 715}, {1160, 655}, {1190, 610}, {1240, 640}, {1300, 655}, {1370, 610}, {1420, 500}, {1425, 330}, {1405, 180}, {1430, 40}, {1370, -160}, {1420, -500}, {1500, -900}};
  coastLine = smooth(edge, 10); coastLine.push_back({-900, -900});

  W = (int)((X1 - X0) / G); H = (int)((Z1 - Z0) / G);
  HT.assign((size_t)W * H, 0); MT.assign((size_t)W * H, ROUGH); AUX.assign((size_t)W * H, 0);
  struct B { P c; float r; int s; float el, a; }; vector<B> sand, pond;
  for (int i = 0; i < 18; i++) {
    auto& h = holes[i]; P g = h.c.back(), q = h.path[h.path.size() - 6]; float a = atan2f(g.y - q.y, g.x - q.x);
    int n = 2 + (int)(hash2(i, 3) * 2.2f);
    for (int k = 0; k < n; k++) { float aa = a + (k % 2 ? 1 : -1) * (1.0f + .75f * hash2(i, k, 7)); float r = 21 + 5 * hash2(i, k, 9); sand.push_back({{g.x + cosf(aa) * r, g.y + sinf(aa) * r}, 6.5f + 3.5f * hash2(i, k, 11), i * 7 + k, .62f, aa + 1.57f}); }
    if (h.len > 220) for (int k = 0; k < 2; k++) { P m = h.path[(int)(h.path.size() * (.55f + .13f * k))], m2 = h.path[(int)(h.path.size() * (.55f + .13f * k)) + 1]; float na = atan2f(m2.y - m.y, m2.x - m.x) + ((k + i) % 2 ? 1.57f : -1.57f); sand.push_back({{m.x + cosf(na) * 22, m.y + sinf(na) * 22}, 8 + 3 * hash2(i, k, 21), i * 13 + k + 100, .55f, na + 1.57f}); }
  }
  pond = {{{360, 200}, 62, 501, .62f, .35f}, {{1035, 455}, 42, 502, .6f, -.5f}, {{690, 330}, 30, 503, .7f, 1.2f}};
  auto blob = [](const B& b, float x, float y) {
    float dx = x - b.c.x, dy = y - b.c.y, ca = cosf(b.a), sa = sinf(b.a); float u = dx * ca + dy * sa, v = (-dx * sa + dy * ca) / b.el;
    float r = hypotf(u, v), an = atan2f(v, u); return r - b.r * (1 + .24f * sinf(3 * an + b.s) + .13f * sinf(5 * an + b.s * 2.3f));
  };
  // trees
  struct T { float x, y, r, h; int s; }; const float cs = 9; int tw = (int)((X1 - X0) / cs) + 1, th = (int)((Z1 - Z0) / cs) + 1; vector<T> tr(tw * th);
  auto pass = [&](auto fn) { atomic<int> row{0}; vector<thread> t; for (int k = 0; k < 10; k++) t.emplace_back([&] { int j; while ((j = row++) < H) fn(j); }); for (auto& q : t) q.join(); };
  vector<float> FD((size_t)W * H), CD((size_t)W * H);
  pass([&](int j) {
    for (int i = 0; i < W; i++) {
      float x = X0 + i * G, y = Z0 + j * G; size_t id = (size_t)j * W + i;
      float wob = (fbm(x * .035f, y * .035f, 4, 40) - .5f) * 26 + (fbm(x * .16f, y * .16f, 3, 44) - .5f) * 7;
      float cd = polySigned(coastLine, {x, y}) + wob; CD[id] = cd; // <0 land
      float land = sat(-cd / 60);
      float base = 3 + 9 * ss(0, 14, -cd) + 26 * ss(560, -120, y) * land + (fbm(x * .006f, y * .006f, 5, 3) - .45f) * 34 * land;
      float fd = 1e9, gd = 1e9, td = 1e9, along = 0, across = 0; 
      for (auto& h : holes) {
        int n = h.path.size(); float acc = 0;
        for (int k = 0; k + 1 < n; k++) {
          float t, L = hypotf(h.path[k + 1].x - h.path[k].x, h.path[k + 1].y - h.path[k].y);
          float d = segd({x, y}, h.path[k], h.path[k + 1], t), s = (acc + t * L) / h.len;
          float w = 17.5f + 6 * sinf(s * 9 + h.c[0].x) + (vn(x * .05f, y * .05f, 5) - .5f) * 8;
          float start = h.len < 220 ? .72f : .3f; float cut = max(0.f, (start - s)) * h.len; 
          float e = d - w + cut * 1.4f; e = max(e, (s - .985f) * h.len);
          if (e < fd) { fd = e; along = acc + t * L; float cr = (h.path[k + 1].x - h.path[k].x) * (y - h.path[k].y) - (h.path[k + 1].y - h.path[k].y) * (x - h.path[k].x); across = cr / L; }
          acc += L;
        }
        P g = h.c.back(); float an = atan2f(y - g.y, x - g.x); float r = hypotf(x - g.x, y - g.y) - 13.5f * (1 + .16f * sinf(2 * an + g.x) + .08f * sinf(3 * an + g.y)); gd = min(gd, r);
        P t0 = h.c[0], t1 = h.path[3]; float a = atan2f(t1.y - t0.y, t1.x - t0.x);
        for (int k = 0; k < 3; k++) { float ox = t0.x + cosf(a) * k * 15, oy = t0.y + sinf(a) * k * 15; float dx = x - ox, dy = y - oy; float u = fabsf(dx * cosf(a) + dy * sinf(a)) - 5, v = fabsf(-dx * sinf(a) + dy * cosf(a)) - 4; td = min(td, max(u, v)); }
      }
      FD[id] = min(fd, min(gd - 6, td - 4));
      float bd = 1e9; for (auto& b : sand) if (fabsf(b.c.x - x) < 24 && fabsf(b.c.y - y) < 24) bd = min(bd, blob(b, x, y));
      float pd = 1e9; for (auto& b : pond) pd = min(pd, blob(b, x, y));
      float roll = (fbm(x * .03f, y * .03f, 4, 8) - .5f) * 3.2f * land; 
      float h = base + roll; h += 1.3f * ss(12, -2, gd); if (td < 6) h += .8f * ss(5, 0, td);
      uint8_t m = ROUGH; float aux = 0;
      if (fd < 0) { m = FAIR; aux = along; (void)across; }
      if (gd < 4) m = FRINGE; if (gd < 0) m = GREEN; if (td < 0) m = TEE;
      if (bd < 0) { m = SAND; h -= 1.6f * ss(0, -3.2f, bd); } else if (bd < 2.2f) { h += .7f * ss(2.2f, 0, bd); if (m == GREEN) m = FRINGE; }
      if (pd < 0) { m = POND; } 
      if (pd < 26) h = mixf(9 + base * .35f + 1.1f * ss(0, 6, pd), h, ss(4, 26, pd)); if (pd < 0) h = 9 + base * 0.f + 0; 
      if (cd > -9 && m == ROUGH) { m = BEACH; aux = 1 - sat(-cd / 9); }
      if (cd > 0) { h = -.05f * cd - .2f; m = SEA; aux = cd; } else h = h * ss(-0.5f, 7, -cd) + .15f;
      HT[id] = h; MT[id] = m; AUX[id] = aux;
    }
  });
  // pond level flat
  for (auto& b : pond) { float mn = 1e9; int r = (int)(b.r * 1.5f / G), ci = (int)((b.c.x - X0) / G), cj = (int)((b.c.y - Z0) / G); for (int j = cj - r; j < cj + r; j++) for (int i = ci - r; i < ci + r; i++) { size_t id = (size_t)j * W + i; if (MT[id] == POND) mn = min(mn, HT[id]); } for (int j = cj - r; j < cj + r; j++) for (int i = ci - r; i < ci + r; i++) { size_t id = (size_t)j * W + i; if (MT[id] == POND) HT[id] = mn; } }
  auto at = [&](vector<float>& a, float x, float y) { int i = min(W - 1, max(0, (int)((x - X0) / G))), j = min(H - 1, max(0, (int)((y - Z0) / G))); return a[(size_t)j * W + i]; };
  for (int j = 0; j < th; j++) for (int i = 0; i < tw; i++) {
    T t; t.x = X0 + (i + .1f + .8f * hash2(i, j, 60)) * cs; t.y = Z0 + (j + .1f + .8f * hash2(i, j, 61)) * cs; t.s = i * 131 + j; t.r = 0;
    float f = at(FD, t.x, t.y), cd = at(CD, t.x, t.y); float dens = fbm(t.x * .012f, t.y * .012f, 4, 70);
    bool pondNear = false; for (auto& b : pond) if (blob(b, t.x, t.y) < 6) pondNear = true;
    float club = hypotf(t.x - 700, t.y - 580);
    float need = f > 34 ? .30f : f > 17 ? .5f : 9; if (cd > -16) need += .18f;
    if (f > 11 && cd < -7 && !pondNear && club > 56 && dens > need * (.75f + .5f * hash2(i, j, 62))) { t.r = 3.4f + 3.4f * hash2(i, j, 63) * (f > 30 ? 1.25f : 1); t.h = t.r * (1.25f + .7f * hash2(i, j, 64)); }
    tr[j * tw + i] = t;
  }
  vector<float> H2 = HT; 
  pass([&](int j) {
    for (int i = 0; i < W; i++) {
      float x = X0 + i * G, y = Z0 + j * G; size_t id = (size_t)j * W + i; int ti = (int)((x - X0) / cs), tj = (int)((y - Z0) / cs); float best = 0, hue = 0;
      for (int b = -1; b <= 1; b++) for (int a = -1; a <= 1; a++) {
        int u = ti + a, v = tj + b; if (u < 0 || v < 0 || u >= tw || v >= th) continue; T& t = tr[v * tw + u]; if (t.r <= 0) continue;
        float dx = x - t.x, dy = y - t.y, an = atan2f(dy, dx), r = t.r * (1 + .17f * sinf(5 * an + t.s) + .10f * sinf(9 * an + t.s * 1.7f)), d = hypotf(dx, dy) / r; if (d >= 1) continue;
        float dome = t.h * (.42f + .58f * sqrtf(1 - d * d)) + (vn(x * .9f, y * .9f, 90) - .5f) * 1.9f + (vn(x * .4f, y * .4f, 91) - .5f) * 1.6f;
        if (dome > best) { best = dome; hue = hash2(t.s, 5, 66); }
      }
      if (best > 0) { H2[id] = HT[id] + best; MT[id] = TREE; AUX[id] = hue; }
    }
  });
  HT.swap(H2);
  // cart path beside each hole
  for (auto& h : holes) { int n = h.path.size(); auto nrm = [&](int q) { P a = h.path[max(0, q - 1)], b = h.path[min(n - 1, q + 1)]; float l = hypotf(b.x - a.x, b.y - a.y); return P{-(b.y - a.y) / l, (b.x - a.x) / l}; }; for (int k = 0; k + 1 < n; k++) { P a = h.path[k], b = h.path[k + 1]; float L = hypotf(b.x - a.x, b.y - a.y); P n0 = nrm(k), n1 = nrm(k + 1); for (float s = 0; s < L; s += .15f) { float t = (k + s / L) / n; P nn{mixf(n0.x, n1.x, s / L), mixf(n0.y, n1.y, s / L)}; float off = 27 + 4 * sinf(t * 11 + a.x * .01f); float px = a.x + (b.x - a.x) * s / L + nn.x * off, py = a.y + (b.y - a.y) * s / L + nn.y * off; for (float q = -1.1f; q <= 1.1f; q += .3f) { int i = (int)((px + nn.x * q - X0) / G), j = (int)((py + nn.y * q - Z0) / G); if (i < 0 || j < 0 || i >= W || j >= H) continue; size_t id = (size_t)j * W + i; if (MT[id] == ROUGH) MT[id] = PATH; } } } }
  // clubhouse
  struct R { float x, y, w, d, a, h; }; vector<R> rs = {{700, 582, 21, 8, .15f, 7}, {684, 596, 7, 12, .15f, 6}, {724, 598, 6, 9, .15f, 5.5f}};
  float gh = at(HT, 700, 610); for (int j = 0; j < H; j++) { float y = Z0 + j * G; if (y < 540 || y > 640) continue; for (int i = 0; i < W; i++) { float x = X0 + i * G; if (x < 650 || x > 760) continue; size_t id = (size_t)j * W + i; for (auto& r : rs) { float dx = x - r.x, dy = y - r.y; float u = dx * cosf(r.a) + dy * sinf(r.a), v = -dx * sinf(r.a) + dy * cosf(r.a); if (fabsf(u) < r.w && fabsf(v) < r.d) { float hip = min(r.w - fabsf(u), r.d - fabsf(v)); float hh = gh + r.h * .6f + min(hip * .55f, r.h * .7f); if (MT[id] != ROOF || hh > HT[id]) HT[id] = hh; MT[id] = ROOF; } } } }
}

static inline float hAt(float x, float z) {
  float u = (x - X0) / G, v = (z - Z0) / G; if (u < 0 || v < 0 || u >= W - 1 || v >= H - 1) return -8; int i = (int)u, j = (int)v; float a = u - i, b = v - j; const float* p = &HT[(size_t)j * W + i];
  return (p[0] * (1 - a) + p[1] * a) * (1 - b) + (p[W] * (1 - a) + p[W + 1] * a) * b;
}
static const float TOP = 95;
static bool march(V o, V d, float tmax, float& t, float soft = 1) {
  if (o.y > TOP) { if (d.y >= 0) return false; float s = (TOP - o.y) / d.y; t = max(t, s); }
  for (int i = 0; i < 1400; i++) {
    V p = o + d * t; if (p.y > TOP && d.y > 0) return false; if (t > tmax) return false; float g = p.y - max(0.f, hAt(p.x, p.z)); if (g < .02f * soft) { return true; }
    t += max(.18f * soft, min(g * .55f, 14.f)) * (1 + t * .0004f);
  }
  return false;
}
struct Look { V sun, sunC, zen, hor, fog; float fogD, exposure, seaDeep, sunSize; V trees; float glow; };
static Look L;
static V sky(V d) {
  float y = max(0.f, d.y); V c = mix(L.hor, L.zen, powf(sat(y * 1.35f), .55f)); float s = max(0.f, dot(d, L.sun)); 
  c = c + L.sunC * (L.glow * (.10f * powf(s, 7) + .22f * powf(s, 60)));
  // soft cloud bands
  if (d.y > .008f) { float u = d.x / (d.y + .13f), v = d.z / (d.y + .13f); float n = fbm(u * .55f + 3, v * 1.5f, 6, 200); float m = ss(.52f, .74f, n) * ss(.0f, .10f, d.y) * .62f; V cc = mix(L.hor * 1.05f, L.sunC * .42f + L.hor * .55f, sat(.35f + .9f * s)); c = mix(c, cc, m); }
  return c;
}
static V shade(V o, V d, uint32_t& rng) {
  auto rnd = [&] { rng = h32(rng + 0x9e3779b9u); return (rng & 0xffffff) / 16777216.f; };
  float t = 0; bool hit = march(o, d, 6000, t); 
  if (!hit) { if (d.y >= -.0002f) return sky(d); t = -o.y / d.y; }
  V p = o + d * t; if (!hit) p.y = 0; int i = (int)((p.x - X0) / G - .5f + rnd()), j = (int)((p.z - Z0) / G - .5f + rnd()); bool in = i > 1 && j > 1 && i < W - 2 && j < H - 2; size_t id = in ? (size_t)j * W + i : 0; uint8_t m = in ? MT[id] : SEA; float aux = in ? AUX[id] : 900;
  if (!in) { float cd = polySigned(coastLine, {p.x, p.z}); m = cd > 0 ? SEA : TREE; aux = cd > 0 ? cd : .4f; }
  V n{0, 1, 0}; V col; bool water = m == SEA || m == POND;
  float e = .55f; if (!water && in) n = norm(V{hAt(p.x - e, p.z) - hAt(p.x + e, p.z), 2 * e, hAt(p.x, p.z - e) - hAt(p.x, p.z + e)});
  float g1 = fbm(p.x * .5f, p.z * .5f, 3, 300), g2 = fbm(p.x * .045f, p.z * .045f, 4, 310), g3 = vn(p.x * 2.2f, p.z * 2.2f, 320);
  float stripe = 0; V a;
  switch (m) {
    case FAIR: stripe = sinf(aux * 3.14159f / 9.5f) > 0 ? 1 : 0; a = mix(hex(0x6f9a3c), hex(0x86b04a), stripe) * (.86f + .28f * g2) * (.93f + .14f * g1); break;
    case FRINGE: a = hex(0x7ba545) * (.9f + .2f * g2); break;
    case GREEN: stripe = (((int)floorf((p.x + p.z) / 2.6f)) & 1); a = mix(hex(0x9cc561), hex(0xabd06f), stripe) * (.95f + .1f * g1); break;
    case TEE: a = hex(0x93bd58) * (.95f + .1f * g1); break;
    case SAND: a = hex(0xd9c9a2) * (.90f + .12f * g3); break;
    case PATH: a = hex(0xb5a98d); break;
    case ROOF: a = hex(0xb65c42) * (.85f + .3f * vn(p.x * .3f, p.z * 3, 330)); break;
    case BEACH: a = mix(hex(0x77793f), hex(0xe9dcbb), ss(.25f, .7f, aux + (g1 - .5f) * .5f)); break;
    case TREE: a = mix(hex(0x274d22), hex(0x56802f), aux) * (.62f + .76f * g1); a = a * L.trees; break;
    default: a = mix(hex(0x4f7a30), hex(0x86903f), ss(.38f, .68f, g2)) * (.80f + .40f * g1); }
  V sunJ = norm(L.sun + V{rnd() - .5f, rnd() - .5f, rnd() - .5f} * L.sunSize);
  if (water) {
    float far = sat(t / 2600); float amp = (m == POND ? .012f : .055f) * (1 - .7f * far); 
    V wn = norm(V{(fbm(p.x * .10f, p.z * .22f, 5, 400) - .5f) * amp * 4, 1, (fbm(p.x * .12f + 9, p.z * .26f, 5, 410) - .5f) * amp * 4});
    V r = d - wn * (2 * dot(d, wn)); if (r.y < .02f) r.y = .02f; r = norm(r); float fr = .02f + .98f * powf(1 - max(0.f, -dot(d, wn)), 5); fr = min(fr, .85f);
    V sh, reefc; if (m == POND) { sh = hex(0x2f5a4c); } else {
      float reef = 95 + (fbm(p.x * .012f, p.z * .012f, 4, 420) - .5f) * 110; float dd = aux; 
      V shallow = mix(hex(0xbfe0c8), hex(0x4fb3ad), ss(0, 46, dd)); shallow = shallow * (.82f + .36f * fbm(p.x * .05f, p.z * .05f, 4, 430)); V deep = hex(0x0d4a68) * L.seaDeep; 
      sh = mix(shallow, deep, ss(reef - 18, reef + 34, dd));
      float foam = ss(9, 0, fabsf(dd - reef - 6 + (fbm(p.x * .06f, p.z * .06f, 4, 440) - .5f) * 26)) * ss(.42f, .6f, fbm(p.x * .16f, p.z * .3f, 4, 450)); foam = max(foam, ss(3.2f, .4f, dd) * .8f); sh = mix(sh, hex(0xf4f7f2), sat(foam) * .85f); }
    float ts = .6f; bool shd = march(p + V{0, .3f, 0}, sunJ, 320, ts, 2); V amb = mix(L.hor, L.zen, .55f); V body = sh * (amb * .62f + L.sunC * (max(0.f, L.sun.y) * (shd ? 0 : 1) * .9f)); 
    float tr = .8f; V rc = march(p + V{0, .3f, 0}, r, 400, tr, 3) ? hex(0x2b4623) * (L.hor + L.sunC * .3f) * .7f : sky(r); float sp = powf(max(0.f, dot(r, L.sun)), 420); 
    col = mix(body, rc, fr) + L.sunC * (shd ? 0 : sp * 1.6f);
  } else {
    V q = p + n * .12f + V{0, .1f, 0}; float nl = max(0.f, dot(n, L.sun)); float ts = .35f; bool shd = nl <= 0 || march(q, sunJ, 420, ts);
    float u = rnd(), v = rnd() * 6.2831853f; float rr = sqrtf(u); V tx = norm(cross(fabsf(n.y) < .99f ? V{0, 1, 0} : V{1, 0, 0}, n)), ty = cross(n, tx); V w = norm(tx * (rr * cosf(v)) + ty * (rr * sinf(v)) + n * sqrtf(1 - u));
    float ta = .3f; bool occ = march(q, w, 46, ta, 1.6f); V amb = occ ? hex(0x49602f) * (L.hor * .25f + L.sunC * .10f) : sky(w) * 1.02f + V{.02f, .02f, .02f};
    V sunl = L.sunC * (shd ? 0 : nl); if (m == TREE || m == ROUGH || m == FAIR) { float back = powf(max(0.f, dot(d, L.sun)), 3) * .35f; sunl = sunl * (1 + back); }
    col = a * (sunl + amb);
  }
  float f = 1 - expf(-powf(t / L.fogD, 1.35f)); V fc = mix(L.fog, L.fog + L.sunC * .16f, powf(max(0.f, dot(d, L.sun)), 6)); return mix(col, fc, f);
}
static float tone(float x) { x *= L.exposure; x = (x * (2.51f * x + .03f)) / (x * (2.43f * x + .59f) + .14f); x = sat(x); return x <= .0031308f ? x * 12.92f : 1.055f * powf(x, 1 / 2.4f) - .055f; }

int main(int ac, char** av) {
  string shot = av[1]; int w = atoi(av[2]), h = atoi(av[3]), spp = atoi(av[4]); build();
  V eye, look; float fov = 40; bool ortho = false; float ow = 0; V up{0, 1, 0}; float roll = 0; (void)roll;
  auto sunAt = [](float az, float el) { az *= .0174533f; el *= .0174533f; return norm(V{cosf(el) * sinf(az), sinf(el), cosf(el) * cosf(az)}); };
  Look day{sunAt(135, 40), {4.4f, 4.0f, 3.3f}, hex(0x3f7fc0) * 1.1f, hex(0xbfdcec) * 1.05f, hex(0xb9d3e2) * .95f, 5200, .52f, 1.f, .05f, {1, 1, 1}, .5f};
  L = day;
  if (shot == "routing") { eye = {690, 1500, 1330}; look = {690, 0, 395}; fov = 38; L.sun = sunAt(-62, 24); L.sunC = {5.2f, 3.9f, 2.6f}; L.fogD = 9000; L.exposure = .56f; }
  if (shot == "hole") { ortho = true; eye = {1010, 900, 0}; L.sun = sunAt(-55, 30); L.fogD = 90000; }
  if (shot == "routing-tall") { eye = {2080, 1650, 420}; look = {800, 0, 420}; fov = 39; L.sun = sunAt(20, 26); L.sunC = {5.2f, 3.9f, 2.6f}; L.fogD = 9000; L.exposure = .56f; }
  if (shot == "horizon") { eye = {1700, 60, 1300}; look = {2500, 95, 2600}; fov = 42; L.sun = sunAt(33, 3.2f); L.sunC = {5.4f, 3.0f, 1.5f}; L.zen = hex(0x22385c) * .6f; L.hor = hex(0xe9bd93) * .8f; L.fog = hex(0xc9a68c) * .6f; L.fogD = 5200; L.exposure = .62f; L.glow = 1.1f; }
  // Overrides for composing a shot: ex ey ez lx ly lz fov az el
  if (ac > 15 && !ortho) { eye = {(float)atof(av[7]), (float)atof(av[8]), (float)atof(av[9])}; look = {(float)atof(av[10]), (float)atof(av[11]), (float)atof(av[12])}; fov = atof(av[13]); L.sun = sunAt(atof(av[14]), atof(av[15])); }
  float cx = 0, cz = 0, ang = 0; if (shot == "hole") { cx = 985; cz = 555; ow = 250; ang = -.42f; }
  // Overhead shots take: centre x, centre z, metres across, angle, sun azimuth, sun height
  if (ortho && ac > 12) { cx = atof(av[7]); cz = atof(av[8]); ow = atof(av[9]); ang = atof(av[10]); L.sun = sunAt(atof(av[11]), atof(av[12])); }
  V f = norm(look - eye), r = norm(cross(f, up)), u = cross(r, f); float k = tanf(fov * .5f * .0174533f); float asp = (float)w / h;
  vector<V> img((size_t)w * h); atomic<int> row{0}; vector<thread> ts;
  for (int q = 0; q < 10; q++) ts.emplace_back([&] { int y; while ((y = row++) < h) for (int x = 0; x < w; x++) { V s{0, 0, 0}; uint32_t rng = h32(x * 1973 + y * 9277 + 26699); for (int a = 0; a < spp; a++) { rng = h32(rng + a); float jx = (rng & 0xffff) / 65536.f, jy = (rng >> 16) / 65536.f; float px = (x + jx) / w * 2 - 1, py = 1 - (y + jy) / h * 2; V o = eye, d; if (ortho) { float ox = px * ow * .5f, oz = -py * ow * .5f / asp; o = {cx + ox * cosf(ang) - oz * sinf(ang), 400, cz + ox * sinf(ang) + oz * cosf(ang)}; d = norm(V{.0001f, -1, .0001f}); } else d = norm(f + r * (px * k * asp) + u * (py * k)); V c = shade(o, d, rng); s = s + V{min(c.x, 14.f), min(c.y, 14.f), min(c.z, 14.f)}; } img[(size_t)y * w + x] = s * (1.f / spp); } });
  for (auto& t : ts) t.join();
  auto fail = [](const char* path) { perror(path); return 1; };
  FILE* o = fopen(av[5], "wb"); if (!o) return fail(av[5]);
  fprintf(o, "P6\n%d %d\n255\n", w, h); for (auto& c : img) { uint8_t b[3] = {(uint8_t)(tone(c.x) * 255.f + .5f), (uint8_t)(tone(c.y) * 255.f + .5f), (uint8_t)(tone(c.z) * 255.f + .5f)}; fwrite(b, 1, 3, o); }
  if (bool bad = ferror(o); fclose(o) || bad) return fail(av[5]);
  if (ac > 6) { FILE* j = fopen(av[6], "w"); if (!j) return fail(av[6]);
    auto proj = [&](P p) { float y = max(0.f, hAt(p.x, p.y)); if (ortho) { float dx = p.x - cx, dz = p.y - cz; float ox = dx * cosf(ang) + dz * sinf(ang), oz = -dx * sinf(ang) + dz * cosf(ang); return P{(ox / (ow * .5f) + 1) * 50, (oz / (ow * .5f / asp) + 1) * 50}; } V v = V{p.x, y, p.y} - eye; float dz = dot(v, f); return P{(dot(v, r) / dz / (k * asp) + 1) * 50, (1 - dot(v, u) / dz / k) * 50}; }; fprintf(j, "["); for (int i = 0; i < 18; i++) { fprintf(j, "%s{\"hole\":%d,\"path\":[", i ? "," : "", i + 1); auto& pt = holes[i].path; for (size_t q = 0; q < pt.size(); q += (q + 4 < pt.size() ? 4 : max<size_t>(1, pt.size() - 1 - q))) { P a = proj(pt[q]); fprintf(j, "%s[%.2f,%.2f]", q ? "," : "", a.x, a.y); } fprintf(j, "]}"); } fprintf(j, "]\n");
    if (bool bad = ferror(j); fclose(j) || bad) return fail(av[6]); }
}
