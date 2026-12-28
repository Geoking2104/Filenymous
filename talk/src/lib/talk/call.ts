import { useEffect, useRef, useState } from "react";
import { signalCall } from "@/lib/talk/model";

type Phase = "idle" | "calling" | "in";
type Signal = { circleId?: string; kind?: string; from?: string; payload?: unknown };

const iceServers = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] }];

export function useCircleCall(circleId: string | undefined, meId: string) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [failed, setFailed] = useState(false);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localRef = useRef<MediaStream | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const circleRef = useRef(circleId);
  const meRef = useRef(meId);
  const seenRef = useRef(new Set<string>());
  circleRef.current = circleId;
  meRef.current = meId;

  function setPhaseBoth(next: Phase) {
    setPhase(next);
  }

  function stop() {
    localRef.current?.getTracks().forEach((track) => track.stop());
    localRef.current = null;
    setLocalStream(null);
    setRemoteStream(null);
    pcRef.current?.close();
    pcRef.current = null;
    if (audioRef.current) audioRef.current.srcObject = null;
    setPhaseBoth("idle");
  }

  function emit(kind: string, payload: unknown) {
    const id = circleRef.current;
    if (!id) return;
    const frame = { circleId: id, kind, from: meRef.current, payload };
    const channel = new BroadcastChannel("filenymous-talk-call");
    channel.postMessage(frame);
    channel.close();
    signalCall(id, kind, payload);
  }

  async function ensurePc() {
    if (pcRef.current) return pcRef.current;
    const pc = new RTCPeerConnection({ iceServers });
    pc.onicecandidate = (event) => {
      if (event.candidate) emit("ice", event.candidate.toJSON());
    };
    pc.ontrack = (event) => {
      if (!audioRef.current) {
        audioRef.current = new Audio();
        audioRef.current.autoplay = true;
      }
      audioRef.current.srcObject = event.streams[0] ?? new MediaStream([event.track]);
      setRemoteStream(event.streams[0] ?? new MediaStream([event.track]));
      void audioRef.current.play().catch(() => undefined);
      setPhaseBoth("in");
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed") setFailed(true);
    };
    pcRef.current = pc;
    return pc;
  }

  async function onSignal(frame: Signal) {
    if (!frame.circleId || frame.circleId !== circleRef.current || !frame.from || frame.from === meRef.current) return;
    const key = `${frame.from}:${frame.kind}:${JSON.stringify(frame.payload).slice(0, 120)}`;
    if (seenRef.current.has(key)) return;
    seenRef.current.add(key);
    if (frame.kind === "hangup") {
      stop();
      return;
    }
    const pc = await ensurePc();
    if (frame.kind === "offer" && frame.payload) {
      const offer = frame.payload as RTCSessionDescriptionInit;
      await pc.setRemoteDescription(offer);
      if (!localRef.current) {
        const wantsVideo = offer.sdp?.includes("m=video") ?? false;
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: wantsVideo });
        localRef.current = stream;
        setLocalStream(stream);
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      }
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      emit("answer", answer);
      setPhaseBoth("calling");
      return;
    }
    if (frame.kind === "answer" && frame.payload) {
      await pc.setRemoteDescription(frame.payload as RTCSessionDescriptionInit);
      setPhaseBoth("in");
      return;
    }
    if (frame.kind === "ice" && frame.payload) {
      await pc.addIceCandidate(frame.payload as RTCIceCandidateInit).catch(() => undefined);
    }
  }

  useEffect(() => {
    const channel = new BroadcastChannel("filenymous-talk-call");
    const onMsg = (event: MessageEvent) => {
      void onSignal(event.data as Signal).catch(() => setFailed(true));
    };
    const onRelay = (event: Event) => {
      void onSignal((event as CustomEvent<Signal>).detail).catch(() => setFailed(true));
    };
    channel.addEventListener("message", onMsg);
    window.addEventListener("filenymous-call", onRelay);
    return () => {
      channel.removeEventListener("message", onMsg);
      channel.close();
      window.removeEventListener("filenymous-call", onRelay);
      stop();
    };
    // The listener only reads refs, so it stays valid for this circle and seat.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [circleId, meId]);

  async function start(withVideo = false) {
    setFailed(false);
    try {
      const pc = await ensurePc();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: withVideo });
      localRef.current = stream;
      setLocalStream(stream);
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      emit("offer", offer);
      setPhaseBoth("calling");
    } catch {
      setFailed(true);
      stop();
    }
  }

  function hangup() {
    emit("hangup", null);
    stop();
  }

  return { phase, failed, localStream, remoteStream, start, hangup };
}
