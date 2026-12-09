import React from "react";
import { C, SANS, MONO, SERIF, BEBAS } from "../theme";
import { Card } from "../components/Card";
import { Avatar } from "../components/Avatar";
import { useT, usePop, prog, wordAt, chapter, Whip } from "../lib";

/** 0–9s hook: wall of reels -> "studio" invoice -> code -> 60s ring -> pipeline title. Beats synced to words. */
export const Hook: React.FC = () => {
  const t = useT();
  const ch = chapter("hook");
  const b = [0, wordAt("hook", ["выглядит", "looks"]), wordAt("hook", ["код", "code"]), wordAt("hook", ["дай", "give"]), wordAt("hook", ["пайплайн", "весь", "whole"]), ch.end];
  const tiles = ["#FFE3CC", "#16161B", "#FFF0EE", "#F4F2EE", C.accent, "#EAE7E0", "#16161B", "#FFE600"];
  const ring = prog(t, b[3], b[4] + 0.2, (x) => x);

  return (
    <>
      {/* beat 1: wall of reels + avatar */}
      <Whip inAt={-1} outAt={b[1] - 0.1} dx={-300}>
        <div style={{ position: "absolute", left: 70, top: 290, width: 580, display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12 }}>
          {tiles.map((c, i) => {
            const p = prog(t, 0.05 + i * 0.12, 0.45 + i * 0.12);
            return (
              <div
                key={i}
                style={{
                  height: 230,
                  borderRadius: 14,
                  background: c,
                  boxShadow: "0 8px 24px rgba(0,0,0,.12)",
                  opacity: p,
                  transform: `translateY(${(1 - p) * 40}px) rotate(${(i % 3 - 1) * 1.5}deg)`,
                  padding: 10,
                  overflow: "hidden"
                }}
              >
                <div style={{ height: 8, width: "60%", borderRadius: 4, background: "rgba(255,255,255,.6)" }} />
                <div style={{ marginTop: 120, height: 46, borderRadius: 8, background: i % 2 ? "rgba(255,255,255,.18)" : `${C.accent}44` }} />
              </div>
            );
          })}
        </div>
        <div style={{ position: "absolute", left: 255, top: 620, transform: `scale(${0.6 + 0.4 * usePop(0.6)})` }}>
          <Avatar size={210} talking />
        </div>
      </Whip>

      {/* beat 2: studio invoice */}
      <Whip inAt={b[1] - 0.1} outAt={b[2] - 0.1}>
        <Card style={{ position: "absolute", left: 90, top: 370, width: 540, padding: 28 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <b style={{ fontSize: 27 }}>Смета на ролик</b>
            <span style={{ fontSize: 14, fontWeight: 700, background: C.ink, color: "#fff", padding: "5px 12px", borderRadius: 999 }}>
              Студия монтажа
            </span>
          </div>
          {[["Раскадровка", "80 000 ₽"], ["Анимация, 60 сек", "320 000 ₽"], ["Саунд-дизайн", "80 000 ₽"]].map(([a, v]) => (
            <div key={a} style={{ display: "flex", justifyContent: "space-between", padding: "16px 0", borderBottom: `1px solid ${C.line}`, fontSize: 20 }}>
              <span>{a}</span>
              <span style={{ fontFamily: MONO, fontWeight: 600 }}>{v}</span>
            </div>
          ))}
          <div style={{ display: "flex", justifyContent: "space-between", marginTop: 18, fontSize: 34, fontWeight: 800 }}>
            <span>Итого</span>
            <span style={{ color: C.accent }}>480 000 ₽</span>
          </div>
          <div style={{ marginTop: 20, padding: 16, textAlign: "center", borderRadius: 14, background: C.accent, color: "#fff", fontWeight: 700, fontSize: 21 }}>
            Оплатить 480 000 ₽ ➔
          </div>
        </Card>
      </Whip>

      {/* beat 3: it's just code */}
      <Whip inAt={b[2] - 0.1} outAt={b[3] - 0.1} dx={0} dy={260}>
        <div style={{ position: "absolute", left: 90, top: 410, width: 540, background: "#16161b", borderRadius: 20, padding: 28, fontFamily: MONO, fontSize: 21, lineHeight: 1.7, color: "#d6d6e0", boxShadow: "0 18px 44px rgba(0,0,0,.25)" }}>
          <div><span style={{ color: "#c792ea" }}>export const</span> <span style={{ color: "#82aaff" }}>Reel</span> = () =&gt; (</div>
          <div>&nbsp;&nbsp;&lt;<span style={{ color: "#f78c6c" }}>Timeline</span> words=&#123;голос&#125; /&gt;</div>
          <div>&nbsp;&nbsp;&lt;<span style={{ color: "#f78c6c" }}>Captions</span> /&gt;</div>
          <div>&nbsp;&nbsp;&lt;<span style={{ color: "#f78c6c" }}>Cards</span> /&gt;</div>
          <div>);</div>
        </div>
      </Whip>

      {/* beat 4: 60 second ring */}
      <Whip inAt={b[3] - 0.1} outAt={b[4] - 0.1} dx={0} dy={260}>
        <div style={{ position: "absolute", left: 230, top: 430, width: 260, height: 260 }}>
          <svg width="260" height="260" viewBox="0 0 260 260">
            <circle cx="130" cy="130" r="112" fill="#fff" stroke="#e6e4e6" strokeWidth="14" />
            <circle cx="130" cy="130" r="112" fill="none" stroke={C.accent} strokeWidth="14" strokeLinecap="round" strokeDasharray={703} strokeDashoffset={703 * ring} transform="rotate(-90 130 130)" />
          </svg>
          <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", textAlign: "center", fontFamily: SANS }}>
            <div>
              <div style={{ fontSize: 90, fontWeight: 800, lineHeight: 1, color: C.ink }}>60</div>
              <div style={{ fontFamily: BEBAS, fontSize: 19, letterSpacing: 2, color: C.muted }}>СЕКУНД</div>
            </div>
          </div>
        </div>
      </Whip>

      {/* beat 5: title card */}
      <Whip inAt={b[4] - 0.1} outAt={b[5] - 0.25} dx={0} dy={-260}>
        <div style={{ position: "absolute", left: 0, right: 0, top: 470, textAlign: "center", fontFamily: SANS }}>
          <div style={{ fontFamily: BEBAS, fontSize: 18, letterSpacing: 3, color: C.accent }}>ВЕСЬ ПАЙПЛАЙН</div>
          <div style={{ fontSize: 50, fontWeight: 800, marginTop: 12, letterSpacing: -1.5, color: C.ink }}>От сценария</div>
          <div style={{ fontSize: 56, fontFamily: SERIF, fontStyle: "italic", color: C.accent }}>до готового рилса</div>
          <div style={{ marginTop: 18, fontSize: 16, color: C.muted, fontWeight: 500 }}>9 шагов · 1 код · 0 студий</div>
        </div>
      </Whip>
    </>
  );
};
