import { useEffect, useRef } from "react";
import { Composer } from "../../components/Composer";
import { VoiceNote } from "../../components/VoiceNote";
import { useStore } from "../../state/store";
import type { CompanionPhase } from "../../state/types";
import { CompanionAvatar, CozyRoom, resolveTod } from "./scenes/CozyRoom";
import "./cozy.css";

const STATUS: Record<CompanionPhase, string> = {
  idle: "",
  notified: "saw your message",
  reading: "reading…",
  thinking: "thinking…",
  typing: "typing…",
  sent: "sent you a message 💌",
};
const IDLE_STATUS = { sleeping: "napping 💤", music: "listening to music 🎧", scrolling: "scrolling her phone", reading: "reading a book 📖" };

const fmt = (t: number) => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

function greeting() {
  const tod = resolveTod("auto");
  return tod === "morning" ? "Good morning" : tod === "night" ? "Hey, night owl" : tod === "sunset" ? "Good evening" : "Hey you";
}

export function CompanionView() {
  const { s, dispatch, cancelVoice, retryVoice, removeVoiceMsg } = useStore();
  const st = s.settings;
  const msgs = s.messages.companion;
  const list = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const prevLenRef = useRef(msgs.length);
  const phase = s.companionPhase;
  const status = phase === "idle" ? IDLE_STATUS[s.idleActivity] : STATUS[phase];
  const showTyping = (phase === "typing" && !st.liveTyping) || phase === "thinking";
  const lastMsg = msgs[msgs.length - 1];

  const onListScroll = () => {
    const el = list.current;
    if (!el) return;
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 96;
  };

  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const grew = msgs.length > prevLenRef.current;
    prevLenRef.current = msgs.length;
    if (grew && lastMsg?.role === "user") {
      stickRef.current = true;
      el.scrollTop = el.scrollHeight;
      return;
    }
    if (stickRef.current) el.scrollTop = el.scrollHeight;
  }, [msgs.length, lastMsg?.role, lastMsg?.text, showTyping]);

  return (
    <div className="view companion-view">
      <section className="stage cz-stage" aria-label="Companion scene">
        <CozyRoom
          phase={phase}
          activity={s.idleActivity}
          palette={st.palette}
          skin={st.skin}
          hair={st.hair}
          timeOfDay={st.timeOfDay}
          weather={st.weather}
          reducedMotion={st.reducedMotion}
        />
        <div className="cz-caption">
          <span className={"cz-presence" + (phase === "idle" && s.idleActivity === "sleeping" ? " away" : "")} />
          <b>{st.companionName}</b>
          <span>{status}</span>
        </div>
      </section>

      <section className="chat cz-chat" aria-label="Conversation">
        <div className="cz-chat-head">
          <CompanionAvatar palette={st.palette} skin={st.skin} size={40} />
          <div>
            <div className="cz-chat-name">{st.companionName}</div>
            <div className="cz-chat-status">{phase === "idle" ? "here for you, always" : status}</div>
          </div>
          {msgs.length > 0 && (
            <button className="ghost-btn" onClick={() => dispatch({ t: "clear", mode: "companion" })} title="Start fresh">
              new page
            </button>
          )}
        </div>

        <div className="cz-messages" ref={list} onScroll={onListScroll}>
          {msgs.length === 0 && (
            <div className="cz-empty">
              <div className="cz-empty-title">{greeting()} ☁️</div>
              <p>This is your soft place. No tasks, no pressure. Tell {st.companionName} anything, she's listening.</p>
              <div className="cz-chips">
                {["I had a weird day…", "Can I vent for a sec?", "Tell me something nice", "I can't sleep"].map((c) => (
                  <ChipSend key={c} text={c} />
                ))}
              </div>
            </div>
          )}
          {msgs.map((m, i) => {
            const prev = msgs[i - 1];
            const grouped = prev && prev.role === m.role && m.at - prev.at < 120_000;
            return (
              <div key={m.id} className={`cz-row ${m.role}` + (grouped ? " grouped" : "")}>
                {m.role === "assistant" && !grouped && <CompanionAvatar palette={st.palette} skin={st.skin} size={30} />}
                <div className="cz-bubble">
                  {m.audio && (
                    <VoiceNote
                      clip={m.audio}
                      onCancel={() => cancelVoice("companion", m.id)}
                      onRetry={() => retryVoice("companion", m.id)}
                      onRemove={() => removeVoiceMsg("companion", m.id)}
                    />
                  )}
                  {m.text}
                  {m.pending && <span className="caret" />}
                </div>
                {!grouped && <time>{fmt(m.at)}</time>}
              </div>
            );
          })}
          {showTyping && (
            <div className="cz-row assistant">
              <CompanionAvatar palette={st.palette} skin={st.skin} size={30} />
              <div className="cz-bubble typing" aria-label={`${st.companionName} is ${status}`}>
                <i />
                <i />
                <i />
              </div>
            </div>
          )}
        </div>
        <Composer placeholder={`Text ${st.companionName}…`} />
      </section>
    </div>
  );
}

function ChipSend({ text }: { text: string }) {
  const { send } = useStore();
  return (
    <button className="chip" onClick={() => send(text)}>
      {text}
    </button>
  );
}
