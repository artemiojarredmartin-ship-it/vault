"""Builds "Vault Sans": an all-caps webfont drawn in the same language as the
VAULT wordmark (square bowls with quadratic corners, Λ-style A, flat cuts).
Lowercase maps to the capitals, so any text set in it reads uppercase.
Run: python3 tools/make_font.py   (needs fonttools, skia-pathops, brotli)
Writes assets/fonts/vault-sans-{300,400,700}.woff2
"""
import math, os, pathops
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.recordingPen import RecordingPen

UPM, H = 1000, 700
OUT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'fonts')
U, D = pathops.PathOp.UNION, pathops.PathOp.DIFFERENCE

def poly(pts):
    p = pathops.Path(); pen = p.getPen()
    pen.moveTo(pts[0])
    for q in pts[1:]: pen.lineTo(q)
    pen.closePath(); p.simplify(); return p

def rrect(x0, y0, x1, y1, r=(0, 0, 0, 0)):
    """Rounded rect, radii (bl, br, tr, tl); corners are single quadratics like the wordmark."""
    lim = min(x1 - x0, y1 - y0) / 2
    bl, br, tr, tl = [max(0, min(v, lim)) for v in r]
    p = pathops.Path(); pen = p.getPen()
    pen.moveTo((x0 + bl, y0)); pen.lineTo((x1 - br, y0))
    if br: pen.qCurveTo((x1, y0), (x1, y0 + br))
    pen.lineTo((x1, y1 - tr))
    if tr: pen.qCurveTo((x1, y1), (x1 - tr, y1))
    pen.lineTo((x0 + tl, y1))
    if tl: pen.qCurveTo((x0, y1), (x0, y1 - tl))
    if bl: pen.lineTo((x0, y0 + bl)); pen.qCurveTo((x0, y0), (x0 + bl, y0))
    pen.closePath(); return p

class G:
    def __init__(self, s, w):
        self.s, self.W, self.p = s, w, pathops.Path()
        self.R = H * .17 + s            # outer corner radius (wordmark: .38H at stroke .24H)
        self.M = H / 2
    def add(self, q): self.p = pathops.op(self.p, q, U); return self
    def sub(self, q): self.p = pathops.op(self.p, q, D); return self
    def rect(self, x0, y0, x1, y1): return self.add(rrect(x0, y0, x1, y1))
    def ringp(self, x0, y0, x1, y1, r):
        s = self.s
        out = rrect(x0, y0, x1, y1, r)
        inner = [max(v - s, v * .42) if v else 0 for v in r]
        return pathops.op(out, rrect(x0 + s, y0 + s, x1 - s, y1 - s, inner), D)
    def ring(self, x0, y0, x1, y1, r, cuts=()):
        q = self.ringp(x0, y0, x1, y1, r)
        for c in cuts: q = pathops.op(q, rrect(*c), D)
        return self.add(q)
    def hx(self, dx, dy):  # horizontal width of a diagonal stroke of thickness s
        return self.s / math.cos(math.atan2(abs(dx), abs(dy)))
    def diag(self, xa, ya, xb, yb):
        h = self.hx(xb - xa, yb - ya)
        return self.add(poly([(xa - h/2, ya), (xa + h/2, ya), (xb + h/2, yb), (xb - h/2, yb)]))
    def chevron(self, x0, x1, y0, y1, up):
        """V (up=False) or Λ (up=True) filling the box, flat cuts like the wordmark."""
        xm = (x0 + x1) / 2; h = self.s * 1.2
        for _ in range(4): h = self.hx(xm - h/2 - x0, y1 - y0)
        dx = xm - h/2 - x0
        t = (xm - x0 - h) / dx
        yn = y1 + t * (y0 - y1)
        pts = [(x0, y1), (x0 + h, y1), (xm, yn), (x1 - h, y1), (x1, y1), (xm + h/2, y0), (xm - h/2, y0)]
        if up: pts = [(x, y0 + y1 - y) for x, y in pts]
        return self.add(poly(pts))

def glyphs(s):
    """name -> (char list, width factor, draw fn)"""
    R0 = lambda g: g.R
    defs = {}
    def d(chars, wf):
        def wrap(fn): defs[fn.__name__] = (chars, wf, fn); return fn
        return wrap
    T = lambda g: H - g.s
    @d('A', 1.0)
    def A(g): g.chevron(0, g.W, 0, H, True)
    @d('B', .92)
    def B(g):
        r, M, s, W = g.R * .8, g.M, g.s, g.W
        g.rect(0, 0, s, H)
        g.ring(0, M - s/2, W * .93, H, (0, r, r, 0)); g.ring(0, 0, W, M + s/2, (0, r, r, 0))
    @d('C', .92)
    def C(g):
        r, s, W = g.R, g.s, g.W
        g.ring(0, 0, W, H, (r, 0, 0, r), [(W - s - 1, s, W + 1, H - s)])
    @d('D', .95)
    def D_(g):
        r, s, W = g.R, g.s, g.W
        g.ring(0, 0, W, H, (0, r, r, 0))
    @d('E', .8)
    def E(g):
        s, W, M = g.s, g.W, g.M
        g.rect(0, 0, s, H); g.rect(0, H - s, W, H); g.rect(0, M - s/2, W * .9, M + s/2); g.rect(0, 0, W, s)
    @d('F', .78)
    def F(g):
        s, W, M = g.s, g.W, g.M
        g.rect(0, 0, s, H); g.rect(0, H - s, W, H); g.rect(0, M - s/2, W * .9, M + s/2)
    @d('G', .95)
    def G_(g):
        r, s, W, M = g.R, g.s, g.W, g.M
        g.ring(0, 0, W, H, (r, r, 0, r), [(W - s - 1, M + s/2, W + 1, H - s)])
        g.rect(W * .5, M - s/2, W, M + s/2)
    @d('H', .92)
    def H_(g):
        s, W, M = g.s, g.W, g.M
        g.rect(0, 0, s, H); g.rect(W - s, 0, W, H); g.rect(0, M - s/2, W, M + s/2)
    @d('I', 0)
    def I(g): g.rect(0, 0, g.s, H)
    @d('J', .82)
    def J(g):
        r, s, W = g.R, g.s, g.W
        g.ring(0, 0, W, H, (r, r, 0, 0), [(s - 1, s, W - s, H + 1), (-1, H * .38, s + 1, H + 1)])
    @d('K', .9)
    def K(g):
        s, W, M = g.s, g.W, g.M
        g.rect(0, 0, s, H)
        h = g.hx(W - s, H - M)
        g.diag(s + h/2 - s*.35, M, W - h/2, H); g.diag(s + h/2 - s*.35, M, W - h/2, 0)
        g.rect(0, M - s/2, s + h*.6, M + s/2)
    @d('L', .78)
    def L(g): g.rect(0, 0, g.s, H); g.rect(0, 0, g.W, g.s)
    @d('M', 1.12)
    def M_(g):
        s, W = g.s, g.W
        g.rect(0, 0, s, H); g.rect(W - s, 0, W, H); g.chevron(0, W, H * .24, H, False)
    @d('N', .95)
    def N(g):
        s, W = g.s, g.W
        g.rect(0, 0, s, H); g.rect(W - s, 0, W, H)
        h = g.hx(W - s, H)
        g.add(poly([(0, H), (h, H), (W, 0), (W - h, 0)]))
    @d('O', 1.0)
    def O(g): r = g.R; g.ring(0, 0, g.W, H, (r, r, r, r))
    @d('P', .9)
    def P(g):
        r, s, W = g.R * .85, g.s, g.W
        g.rect(0, 0, s, H); g.ring(0, H * .4 - s/2, W, H, (0, r, r, 0))
    @d('Q', 1.0)
    def Q(g):
        r, s, W = g.R, g.s, g.W
        g.ring(0, 0, W, H, (r, r, r, r))
        g.diag(W * .62, H * .3, W - s * .1, -s * .35)
    @d('R', .92)
    def R_(g):
        r, s, W = g.R * .85, g.s, g.W
        yb = H * .4 - s/2
        g.rect(0, 0, s, H); g.ring(0, yb, W, H, (0, r, r, 0))
        h = g.hx(W * .4, yb)
        g.diag(W * .5, yb + s * .5, W - h/2, 0)
    @d('S', .92)
    def S(g):
        r, s, W, M = g.R * .82, g.s, g.W, g.M
        g.ring(0, M - s/2, W, H, (r, 0, 0, r), [(W - s - 1, s + M - s/2, W + 1, H - s), (W - r, M - s/2 - 1, W + 1, M + s/2 + 1)])
        g.ring(0, 0, W, M + s/2, (0, r, r, 0), [(-1, s, s + 1, M - s/2), (-1, s, r, M + s/2 + 1)])
    @d('T', .92)
    def T_(g):
        s, W = g.s, g.W
        g.rect(0, H - s, W, H); g.rect(W/2 - s/2, 0, W/2 + s/2, H)
    @d('U', .95)
    def U_(g):
        r, s, W = g.R, g.s, g.W
        g.ring(0, 0, W, H, (r, r, 0, 0), [(s, s, W - s, H + 1)])
    @d('V', 1.0)
    def V(g): g.chevron(0, g.W, 0, H, False)
    @d('W', 1.45)
    def W_(g):
        W = g.W
        g.chevron(0, W * .56, 0, H, False); g.chevron(W * .44, W, 0, H, False)
    @d('X', .98)
    def X(g):
        W = g.W; h = g.hx(W, H)
        g.diag(h/2, 0, W - h/2, H); g.diag(h/2, H, W - h/2, 0)
    @d('Y', .98)
    def Y(g):
        s, W = g.s, g.W
        g.chevron(0, W, H * .4, H, False); g.rect(W/2 - s/2, 0, W/2 + s/2, H * .45)
    @d('Z', .9)
    def Z(g):
        s, W = g.s, g.W
        g.rect(0, H - s, W, H); g.rect(0, 0, W, s)
        h = g.hx(W, H - 2 * s)
        g.add(poly([(0, s), (h, s), (W, H - s), (W - h, H - s)]))
    # digits
    @d('0', .92)
    def zero(g): r = g.R; g.ring(0, 0, g.W, H, (r, r, r, r))
    @d('1', .5)
    def one(g):
        s, W = g.s, g.W
        g.rect(W - s, 0, W, H); g.rect(0, H - s, W, H)
    @d('2', .9)
    def two(g):
        r, s, W, M = g.R * .82, g.s, g.W, g.M
        g.ring(0, M - s/2, W, H, (0, r, r, 0), [(-1, M + s/2, s + 1, H - s), (-1, M - s/2 - 1, r, H - s)])
        g.ring(0, 0, W, M + s/2, (0, 0, 0, r), [(s, s, W + 1, M - s/2)])
    @d('3', .9)
    def three(g):
        r, s, W, M = g.R * .82, g.s, g.W, g.M
        g.ring(0, M - s/2, W, H, (0, r, r, 0), [(-1, M + s/2, s + 1, H - s), (-1, M - s/2 - 1, W * .28, M + s/2 + 1)])
        g.ring(0, 0, W, M + s/2, (0, r, r, 0), [(-1, s, s + 1, M - s/2), (-1, M - s/2 - 1, W * .28, M + s/2 + 1)])
    @d('4', .92)
    def four(g):
        s, W = g.s, g.W
        x = W * .72
        g.rect(x - s/2, 0, x + s/2, H); g.rect(0, H * .3 - s/2, W, H * .3 + s/2); g.rect(0, H * .3, s, H)
    @d('5', .9)
    def five(g):
        r, s, W, M = g.R * .82, g.s, g.W, g.M
        g.rect(0, H - s, W, H); g.rect(0, M - s/2, s, H)
        g.ring(0, 0, W, M + s/2, (0, r, r, 0), [(-1, s, s + 1, M - s/2)])
    def six_paths(g):
        r, s, W, M = g.R, g.s, g.W, g.M
        r2 = g.R * .82
        g.ring(0, 0, W, H, (r, r, 0, r), [(W - s - 1, r2, W + 1, H - s)])
        g.ring(0, 0, W, M + s/2, (r2, r2, r2, r2))
    @d('6', .92)
    def six(g): six_paths(g)
    @d('9', .92)
    def nine(g):
        six_paths(g)
        rec = RecordingPen(); g.p.draw(rec)
        q = pathops.Path(); rec.replay(TransformPen(q.getPen(), (-1, 0, 0, -1, g.W, H)))
        q.simplify(); g.p = q
    @d('7', .88)
    def seven(g):
        s, W = g.s, g.W
        g.rect(0, H - s, W, H)
        h = g.hx(W * .6, H)
        g.add(poly([(W * .2, 0), (W * .2 + h, 0), (W, H - s), (W - h, H - s)]))
    @d('8', .92)
    def eight(g):
        r, s, W, M = g.R * .82, g.s, g.W, g.M
        g.ring(W * .04, M - s/2, W * .96, H, (r, r, r, r)); g.ring(0, 0, W, M + s/2, (r, r, r, r))
    # punctuation (anything missing falls back to the next font in the stack)
    @d('.', 0)
    def period(g): g.rect(0, 0, g.s, g.s)
    @d(',', 0)
    def comma(g):
        s = g.s; g.rect(0, 0, s, s); g.add(poly([(0, 0), (s, 0), (s * .55, -s * .9), (-s * .2, -s * .9)]))
    @d(':', 0)
    def colon(g): s = g.s; g.rect(0, 0, s, s); g.rect(0, H * .55, s, H * .55 + s)
    @d(';', 0)
    def semi(g):
        s = g.s; comma(g); g.rect(0, H * .55, s, H * .55 + s)
    @d('!', 0)
    def excl(g): s = g.s; g.rect(0, 0, s, s); g.rect(0, s * 1.9, s, H)
    @d('?', .8)
    def quest(g):
        r, s, W, M = g.R * .7, g.s, g.W, g.M
        g.ring(0, M * .8 - s/2, W, H, (0, r, r, 0), [(-1, M * .8 - s/2 - 1, W * .5 - s/2, H - s)])
        g.rect(W * .5 - s/2, s * 1.9, W * .5 + s/2, M * .8)
        g.rect(W * .5 - s/2, 0, W * .5 + s/2, s)
    @d("'’‘", 0)
    def quote(g): g.rect(0, H - g.s * 2, g.s, H)
    @d('"“”', 0)
    def dquote(g): s = g.s; g.rect(0, H - s * 2, s, H); g.rect(s * 2, H - s * 2, s * 3, H)
    @d('-‐', .42)
    def hyphen(g): s = g.s; g.rect(0, g.M - s/2, g.W, g.M + s/2)
    @d('–', .7)
    def endash(g): s = g.s; g.rect(0, g.M - s/2, g.W, g.M + s/2)
    @d('—', 1.2)
    def emdash(g): s = g.s; g.rect(0, g.M - s/2, g.W, g.M + s/2)
    @d('_', .8)
    def under(g): g.rect(0, -g.s * 1.6, g.W, -g.s * .6)
    @d('/', .6)
    def slash(g):
        W = g.W; h = g.hx(W, H * 1.1)
        g.diag(h/2, -H * .05, W - h/2, H * 1.05)
    @d('\\', .6)
    def bslash(g):
        W = g.W; h = g.hx(W, H * 1.1)
        g.diag(h/2, H * 1.05, W - h/2, -H * .05)
    @d('|', 0)
    def bar(g): g.rect(0, -H * .1, g.s, H * 1.1)
    @d('(', .36)
    def lpar(g):
        r, s, W = g.R * .8, g.s, g.W
        g.ring(0, -H * .1, W * 3, H * 1.1, (r, 0, 0, r), [(W, -H, W * 4, H * 2), (s, -H * .1 + s, W * 4, H * 1.1 - s)])
    @d(')', .36)
    def rpar(g):
        r, s, W = g.R * .8, g.s, g.W
        g.ring(-W * 2, -H * .1, W, H * 1.1, (0, r, r, 0), [(-W * 3, -H, 0, H * 2)])
    @d('[', .34)
    def lbr(g): s, W = g.s, g.W; g.rect(0, -H * .1, s, H * 1.1); g.rect(0, -H * .1, W, -H * .1 + s); g.rect(0, H * 1.1 - s, W, H * 1.1)
    @d(']', .34)
    def rbr(g): s, W = g.s, g.W; g.rect(W - s, -H * .1, W, H * 1.1); g.rect(0, -H * .1, W, -H * .1 + s); g.rect(0, H * 1.1 - s, W, H * 1.1)
    @d('+', .62)
    def plus(g):
        s, W, M = g.s, g.W, g.M
        g.rect(0, M - s/2, W, M + s/2); g.rect(W/2 - s/2, M - W/2, W/2 + s/2, M + W/2)
    @d('=', .62)
    def eq(g):
        s, W, M = g.s, g.W, g.M
        g.rect(0, M + s * .5, W, M + s * 1.5); g.rect(0, M - s * 1.5, W, M - s * .5)
    @d('×', .56)
    def times(g):
        W, M = g.W, g.M; h = g.hx(W, W)
        g.diag(h/2, M - W/2, W - h/2, M + W/2); g.diag(h/2, M + W/2, W - h/2, M - W/2)
    @d('·•', 0)
    def mid(g): s = g.s * 1.1; g.rect(0, g.M - s/2, s, g.M + s/2)
    @d('<', .55)
    def lt(g):
        W, M = g.W, g.M
        g.chevron(M - W * .8, M + W * .8, 0, W, True)
        rec = RecordingPen(); g.p.draw(rec)
        q = pathops.Path(); rec.replay(TransformPen(q.getPen(), (0, 1, 1, 0, 0, 0))); q.simplify(); g.p = q
    @d('>', .55)
    def gt(g):
        W, M = g.W, g.M
        g.chevron(M - W * .8, M + W * .8, 0, W, False)
        rec = RecordingPen(); g.p.draw(rec)
        q = pathops.Path(); rec.replay(TransformPen(q.getPen(), (0, 1, 1, 0, 0, 0))); q.simplify(); g.p = q
    @d('→', 1.0)
    def rarr(g):
        s, W, M = g.s, g.W, g.M
        g.rect(0, M - s/2, W - s * .6, M + s/2)
        h = g.hx(H * .32, H * .32)
        g.diag(W - H * .32 - h/2 + s*.2, M + H * .32, W - h/2, M); g.diag(W - H * .32 - h/2 + s*.2, M - H * .32, W - h/2, M)
    @d('←', 1.0)
    def larr(g):
        s, W, M = g.s, g.W, g.M
        g.rect(s * .6, M - s/2, W, M + s/2)
        h = g.hx(H * .32, H * .32)
        g.diag(H * .32 + h/2 - s*.2, M + H * .32, h/2, M); g.diag(H * .32 + h/2 - s*.2, M - H * .32, h/2, M)
    @d('…', 0)
    def ell(g): s = g.s; [g.rect(i * s * 2.2, 0, i * s * 2.2 + s, s) for i in range(3)]
    @d('%', 1.05)
    def pct(g):
        s, W = g.s, g.W; r = g.R * .5; b = W * .34
        g.ring(0, H * .56, b, H, (r,) * 4); g.ring(W - b, 0, W, H * .44, (r,) * 4)
        h = g.hx(W * .6, H); g.diag(W * .2 + h/2, 0, W * .8 - h/2, H)
    @d('#', .8)
    def hash_(g):
        s, W = g.s, g.W
        g.rect(W * .28 - s/2, 0, W * .28 + s/2, H); g.rect(W * .72 - s/2, 0, W * .72 + s/2, H)
        g.rect(0, H * .32 - s/2, W, H * .32 + s/2); g.rect(0, H * .68 - s/2, W, H * .68 + s/2)
    @d('*', .5)
    def star(g):
        s, W = g.s, g.W
        g.rect(W/2 - s/2, H - W, W/2 + s/2, H); g.rect(0, H - W/2 - s/2, W, H - W/2 + s/2)
    return defs

def build(weight, s):
    defs = glyphs(s)
    base = 640
    sb = round(H * .085)
    order = ['.notdef', 'space'] + list(defs)
    cmap, glyf, adv = {32: 'space', 160: 'space'}, {}, {}
    pen = TTGlyphPen(None); glyf['.notdef'] = pen.glyph(); adv['.notdef'] = (round(H * .5), 0)
    pen = TTGlyphPen(None); glyf['space'] = pen.glyph(); adv['space'] = (round(H * .38 + s * .3), 0)
    for name, (chars, wf, fn) in defs.items():
        g = G(s, round(base * wf) if wf else s)
        fn(g)
        g.p.simplify()
        b = g.p.bounds
        x0, x1 = b[0], b[2]
        pen = TTGlyphPen(None)
        g.p.draw(TransformPen(pen, (1, 0, 0, 1, sb - x0, 0)))
        gl = pen.glyph()
        glyf[name] = gl
        adv[name] = (round(x1 - x0 + 2 * sb), round(sb))
        for c in chars:
            cmap[ord(c)] = name
            if c.isalpha(): cmap[ord(c.lower())] = name
    fb = FontBuilder(UPM, isTTF=True)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap(cmap)
    fb.setupGlyf(glyf)
    for n, gl in glyf.items():  # skia winding (CCW outer) -> TrueType (CW outer)
        pass
    fb.setupHorizontalMetrics({n: (adv[n][0], adv[n][1]) for n in order})
    fb.setupHorizontalHeader(ascent=900, descent=-250)
    fam = 'Vault Sans'
    style = {300: 'Light', 400: 'Regular', 700: 'Bold'}[weight]
    fb.setupNameTable({'familyName': fam, 'styleName': style, 'uniqueFontIdentifier': f'VaultSans-{style}',
                       'fullName': f'{fam} {style}', 'psName': f'VaultSans-{style}', 'version': 'Version 1.000'})
    fb.setupOS2(sTypoAscender=900, sTypoDescender=-250, sTypoLineGap=0, usWinAscent=950, usWinDescent=300,
                sCapHeight=H, sxHeight=H, usWeightClass=weight, achVendID='VLT ')
    fb.setupPost(); fb.setupHead(unitsPerEm=UPM)
    f = fb.font
    # outlines from skia are counter-clockwise; TrueType wants clockwise outers
    from fontTools.pens.reverseContourPen import ReverseContourPen
    gs = f.getGlyphSet()
    for n in order:
        if n in ('.notdef', 'space'): continue
        tp = TTGlyphPen(gs); gs[n].draw(ReverseContourPen(tp)); f['glyf'][n] = tp.glyph()
    f['head'].flags |= 0  # keep defaults
    os.makedirs(OUT, exist_ok=True)
    f.flavor = 'woff2'
    path = os.path.join(OUT, f'vault-sans-{weight}.woff2')
    f.save(path); print(path, os.path.getsize(path), 'bytes')
    f.flavor = None; f.save(path.replace('.woff2', '.ttf'))

if __name__ == '__main__':
    for w, s in ((300, 62), (400, 86), (700, 150)):
        build(w, s)
