import React from "react";
import tl from "../timeline.json";
import { C, SANS, SERIF, BEBAS } from "../theme";
import { Avatar } from "../components/Avatar";
import { Card } from "../components/Card";
import { useT, prog, wordAt, chapter, Whip, easeInOut } from "../lib";

/** Recap: full checklist of chapters ticks top->bottom with the avatar riding along, then the "code vs idea" split. */
export const Recap: React.FC = () => {
  const t = useT();
  const ch = chapter("recap");
  const items = ["Старт · сценарий", ...tl.chapters.slice(1, -2).map((c) => c.label), "Готовый рилс"];
  const p = prog(t, wordAt("recap", ["процесс", "from"]), wordAt("recap", ["ролика", "reel"]) + 0.2, easeInOut);
  const split = wordAt("recap", ["код", "code"]) - 0.1;
  const step = 54, top = 310;

  return (
    <>
      <Whip inAt={ch.start} outAt={split} dx={0} dy={300}>
        <div style={{ position: "absolute", left: 140, top, fontFamily: SANS }}>
          <div style={{ position: "absolute", left: 13, top: 14, width: 3.5, height: step * (items.length - 1), background: "#DAD6CD" }} />
          <div style={{ position: "absolute", left: 13, top: 14, width: 3.5, height: step * (items.length - 1) * p, background: C.accent }} />
          {items.map((it, i) => {
            const done = p * (items.length - 1) >= i - 0.05;
            return (
              <div key={i} style={{ position: "absolute", top: i * step, display: "flex", alignItems: "center", gap: 20, whiteSpace: "nowrap" }}>
                <div style={{
                  width: 30, height: 30, borderRadius: 15, background: done ? C.accent : "#fff",
                  border: `3px solid ${done ? C.accent : "#C9C6BE"}`, color: "#fff", fontSize: 16,
                  display: "grid", placeItems: "center", fontWeight: 800
                }}>
                  {done ? "✓" : ""}
                </div>
                <span style={{ fontSize: i === 0 || i === items.length - 1 ? 27 : 24, fontWeight: done ? 700 : 500, color: done ? C.ink : C.muted }}>
                  {it}
                </span>
              </div>
            );
          })}
          <div style={{ position: "absolute", left: 14, top: 14 + step * (items.length - 1) * p, transform: "translate(-50%,-50%)" }}>
            <Avatar size={54} />
          </div>
        </div>
      </Whip>

      <Whip inAt={split} outAt={ch.end - 0.15}>
        <div style={{ position: "absolute", left: 45, right: 45, top: 400, display: "flex", gap: 22 }}>
          {[["КОД", "создает анимацию", wordAt("recap", ["визуал", "motion"])], ["ТЫ", "твоя идея", wordAt("recap", ["смыслом", "idea"])]].map(([k, v, at], i) => {
            const q = prog(t, (at as number) - 0.1, (at as number) + 0.3);
            return (
              <Card
                key={i}
                style={{
                  flex: 1,
                  height: 390,
                  padding: 26,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "space-between",
                  opacity: 0.3 + 0.7 * q,
                  outline: q > 0.5 ? `3px solid ${C.accent}` : "none"
                }}
              >
                <div style={{ fontFamily: BEBAS, fontSize: 22, letterSpacing: 3, color: C.muted }}>{k as string}</div>
                {i === 0 ? <div style={{ fontSize: 72, fontWeight: 800, color: C.accent }}>&lt;/&gt;</div> : <Avatar size={150} talking />}
                <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 34, color: C.accent, textAlign: "center" }}>{v as string}</div>
              </Card>
            );
          })}
        </div>
      </Whip>
    </>
  );
};
