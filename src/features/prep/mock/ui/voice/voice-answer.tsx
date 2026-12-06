"use client";

import { Mic, Square, Volume2, VolumeX } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { AUDIO_LIMITS } from "@/config/ai";
import {
  AUDIO_BITS_PER_SECOND,
  canRecord,
  clock,
  MAX_RECORD_MS,
  micFailure,
  MIN_RECORD_SECONDS,
  pickMimeType,
} from "./recorder";

type Mic =
  | "idle"
  | "requesting"
  | "recording"
  | "uploading"
  | "transcribing"
  | "denied"
  | "unsupported"
  | "error";
type Listen = "idle" | "loading" | "playing" | "unavailable";

interface Props {
  sessionId: string;
  /** The question's number in the session: the server finds its words, the browser never sends them. */
  seq: number;
  /** Only its length is used: a question too long to speak has no Hear button. */
  question: string;
  /** Blocks recording while the answer is being sent. */
  disabled: boolean;
  /** Gets the transcript to put in the answer box, where it can be edited. */
  onTranscript: (text: string) => void;
}

/** Hear the question and answer by voice. The typed answer box stays the way to send it. */
export function VoiceAnswer({ sessionId, seq, question, disabled, onTranscript }: Props) {
  const t = useTranslations("mock.voice");
  const [mic, setMic] = useState<Mic>("idle");
  const [listen, setListen] = useState<Listen>("idle");
  const [problem, setProblem] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const [done, setDone] = useState(false);

  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timers = useRef<{
    stop?: ReturnType<typeof setTimeout>;
    tick?: ReturnType<typeof setInterval>;
  }>({});
  const request = useRef<XMLHttpRequest | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const audioUrl = useRef<string | null>(null);
  const speaking = useRef<AbortController | null>(null);
  /** The spoken question, kept so hearing it again costs no second call. */
  const spoken = useRef<Blob | null>(null);
  const stopButton = useRef<HTMLButtonElement>(null);
  const recordButton = useRef<HTMLButtonElement>(null);
  const mounted = useRef(true);

  const releaseMic = useCallback(() => {
    clearTimeout(timers.current.stop);
    clearInterval(timers.current.tick);
    stream.current?.getTracks().forEach((track) => {
      track.stop();
    });
    stream.current = null;
  }, []);

  const releaseAudio = useCallback(() => {
    speaking.current?.abort();
    speaking.current = null;
    audio.current?.pause();
    audio.current = null;
    if (audioUrl.current) URL.revokeObjectURL(audioUrl.current);
    audioUrl.current = null;
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      recorder.current?.stop();
      releaseMic();
      request.current?.abort();
      releaseAudio();
    };
  }, [releaseAudio, releaseMic]);

  // The Stop button takes focus when recording starts, so a keyboard user can end it at once.
  useEffect(() => {
    if (mic === "recording") stopButton.current?.focus();
    // After a refusal the keyboard user is back on the button that starts it again.
    if (mic === "error" || mic === "denied" || mic === "unsupported") recordButton.current?.focus();
  }, [mic]);

  const fail = (state: Mic, message: string) => {
    if (!mounted.current) return;
    setMic(state);
    setProblem(message);
  };

  const send = (blob: Blob, seconds: number) => {
    const xhr = new XMLHttpRequest();
    request.current = xhr;
    xhr.open("POST", `/api/mock/${sessionId}/audio`);
    xhr.setRequestHeader("x-audio-seconds", seconds.toFixed(3));
    xhr.upload.onloadend = () => {
      if (mounted.current) setMic("transcribing");
    };
    xhr.onerror = () => {
      fail("error", t("error.network"));
    };
    xhr.onload = () => {
      let body: { text?: unknown; error?: { message?: unknown } } = {};
      try {
        body = JSON.parse(xhr.responseText) as typeof body;
      } catch {
        // The error below covers an unreadable answer.
      }
      if (xhr.status === 200 && typeof body.text === "string") {
        if (!mounted.current) return;
        setMic("idle");
        setDone(true);
        onTranscript(body.text);
        return;
      }
      if (xhr.status === 401 || xhr.status === 403) {
        window.location.assign("/sign-in");
        return;
      }
      const message = body.error?.message;
      fail("error", typeof message === "string" ? message : t("error.generic"));
    };
    xhr.send(blob);
  };

  const record = async () => {
    if (disabled || mic === "requesting" || mic === "recording") return;
    // A recording still on its way must finish first: a second one would race it.
    if (mic === "uploading" || mic === "transcribing") return;
    // The question must not be heard through the microphone.
    releaseAudio();
    setListen("idle");
    setProblem("");
    setDone(false);
    if (!canRecord()) {
      setMic("unsupported");
      return;
    }
    setMic("requesting");
    let media: MediaStream;
    try {
      media = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      const why = micFailure(error);
      if (why === "denied") fail("denied", "");
      else fail("error", t(why === "missing" ? "error.missing" : "error.generic"));
      return;
    }
    if (!mounted.current) {
      media.getTracks().forEach((track) => {
        track.stop();
      });
      return;
    }
    stream.current = media;
    const type = pickMimeType();
    const chunks: Blob[] = [];
    const rec = new MediaRecorder(media, {
      ...(type && { mimeType: type }),
      audioBitsPerSecond: AUDIO_BITS_PER_SECOND,
    });
    recorder.current = rec;
    const started = performance.now();
    rec.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    rec.onstop = () => {
      releaseMic();
      recorder.current = null;
      if (!mounted.current) return;
      const seconds = (performance.now() - started) / 1000;
      const blob = new Blob(chunks, { type: rec.mimeType });
      if (seconds < MIN_RECORD_SECONDS || blob.size === 0) {
        fail("error", t("error.short"));
        return;
      }
      setMic("uploading");
      send(blob, Math.min(seconds, MAX_RECORD_MS / 1000));
    };
    rec.start();
    setElapsed(0);
    setMic("recording");
    timers.current.tick = setInterval(() => {
      setElapsed((performance.now() - started) / 1000);
    }, 250);
    timers.current.stop = setTimeout(() => {
      if (rec.state === "recording") rec.stop();
    }, MAX_RECORD_MS);
  };

  const stop = () => {
    if (recorder.current?.state === "recording") recorder.current.stop();
  };

  const hear = async () => {
    if (listen === "playing") {
      releaseAudio();
      setListen("idle");
      return;
    }
    if (listen === "loading") return;
    setListen("loading");
    const control = new AbortController();
    speaking.current = control;
    try {
      if (!spoken.current) {
        const response = await fetch(`/api/mock/${sessionId}/tts`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ seq }),
          signal: control.signal,
        });
        if (!response.ok) throw new Error("tts");
        spoken.current = await response.blob();
      }
      const url = URL.createObjectURL(spoken.current);
      if (control.signal.aborted) {
        URL.revokeObjectURL(url);
        return;
      }
      audioUrl.current = url;
      const player = new Audio(url);
      audio.current = player;
      player.onended = () => {
        releaseAudio();
        if (mounted.current) setListen("idle");
      };
      await player.play();
      if (mounted.current) setListen("playing");
    } catch {
      if (control.signal.aborted) return;
      releaseAudio();
      // The question is on the screen as text already: say so, and carry on.
      if (mounted.current) setListen("unavailable");
    }
  };

  const busy = mic === "uploading" || mic === "transcribing" || mic === "requesting";
  const status =
    mic === "requesting"
      ? t("state.requesting")
      : mic === "recording"
        ? t("state.recording")
        : mic === "uploading"
          ? t("state.uploading")
          : mic === "transcribing"
            ? t("state.transcribing")
            : done
              ? t("state.done")
              : "";

  return (
    <section
      aria-labelledby="voice-heading"
      className="bg-muted flex flex-col gap-3 rounded-2xl p-4"
    >
      <h3 id="voice-heading" className="text-sm font-medium">
        {t("heading")}
      </h3>
      <div className="flex flex-wrap items-center gap-2">
        {question.length <= AUDIO_LIMITS.tts.maxInputChars ? (
          <Button variant="outline" aria-busy={listen === "loading"} onClick={() => void hear()}>
            {listen === "playing" ? <VolumeX aria-hidden /> : <Volume2 aria-hidden />}
            {listen === "playing"
              ? t("stopHearing")
              : listen === "loading"
                ? t("loadingAudio")
                : t("hear")}
          </Button>
        ) : null}
        {mic === "recording" ? (
          <Button ref={stopButton} onClick={stop}>
            <Square aria-hidden />
            {t("stop")}
          </Button>
        ) : (
          <Button
            ref={recordButton}
            variant="outline"
            aria-disabled={disabled || busy}
            aria-busy={busy}
            onClick={() => void record()}
          >
            <Mic aria-hidden />
            {mic === "error" || mic === "denied" ? t("again") : t("record")}
          </Button>
        )}
        {mic === "recording" ? (
          <span className="flex items-center gap-2 text-[13px]" aria-hidden>
            <span
              data-testid="recording-dot"
              className="bg-destructive size-2.5 rounded-full motion-safe:animate-pulse"
            />
            {clock(elapsed)} / {clock(MAX_RECORD_MS / 1000)}
          </span>
        ) : null}
      </div>
      <p className="text-muted-foreground text-xs">{t("note")}</p>
      <p role="status" className={status ? "text-[13px]" : "sr-only"}>
        {status}
      </p>
      <p role="status" className={listen === "unavailable" ? "text-[13px]" : "sr-only"}>
        {listen === "unavailable" ? t("hearFailed") : ""}
      </p>
      {mic === "denied" ? (
        <p role="alert" className="bg-warning-soft text-warning rounded-lg px-3 py-2.5 text-[13px]">
          {t("denied")}
        </p>
      ) : null}
      {mic === "unsupported" ? (
        <p role="alert" className="bg-warning-soft text-warning rounded-lg px-3 py-2.5 text-[13px]">
          {t("unsupported")}
        </p>
      ) : null}
      {mic === "error" && problem ? (
        <p
          role="alert"
          className="bg-danger-soft text-destructive rounded-lg px-3 py-2.5 text-[13px]"
        >
          {problem}
        </p>
      ) : null}
    </section>
  );
}
