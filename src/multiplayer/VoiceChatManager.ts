import type { Room } from '@colyseus/sdk';

export interface VoiceSnapshot {
  supported: boolean;
  micEnabled: boolean;
  busy: boolean;
  error: string | null;
  disabledByPlatform: boolean;
  speakingIds: string[];
  mutedPeerIds: string[];
}

interface VoiceSignalPayload {
  from: string;
  type: 'offer' | 'answer' | 'ice';
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

export class VoiceChatManager {
  private room: Room | null = null;
  private mySessionId: string | null = null;
  private localStream: MediaStream | null = null;
  private peers = new Map<string, RTCPeerConnection>();
  private audioEls = new Map<string, HTMLAudioElement>();
  private analysers = new Map<string, { analyser: AnalyserNode; source: MediaStreamAudioSourceNode }>();
  private audioCtx: AudioContext | null = null;
  private levelTimer: number | null = null;
  private pendingIce = new Map<string, RTCIceCandidateInit[]>();

  private micEnabled = false;
  private busy = false;
  private error: string | null = null;
  private disabledByPlatform = false;
  private speakingSet = new Set<string>();
  private mutedPeers = new Set<string>();
  private listeners = new Set<(snap: VoiceSnapshot) => void>();

  public isSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof RTCPeerConnection !== 'undefined' &&
      !!navigator.mediaDevices?.getUserMedia
    );
  }

  public getSnapshot(): VoiceSnapshot {
    return {
      supported: this.isSupported(),
      micEnabled: this.micEnabled,
      busy: this.busy,
      error: this.error,
      disabledByPlatform: this.disabledByPlatform,
      speakingIds: Array.from(this.speakingSet),
      mutedPeerIds: Array.from(this.mutedPeers),
    };
  }

  public subscribe(listener: (snap: VoiceSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const fn of this.listeners) {
      fn(snap);
    }
  }

  public setDisabledByPlatform(disabled: boolean): void {
    this.disabledByPlatform = disabled;
    if (disabled && this.micEnabled) {
      this.setMicEnabled(false);
    }
    this.emit();
  }

  public attach(room: Room, mySessionId: string): void {
    this.detach();
    this.room = room;
    this.mySessionId = mySessionId;
    this.error = null;

    room.onMessage('voice:signal', (payload: VoiceSignalPayload) => {
      void this.handleSignal(payload);
    });

    this.startLevelPolling();
    this.emit();
  }

  public detach(): void {
    if (this.levelTimer !== null) {
      window.clearInterval(this.levelTimer);
      this.levelTimer = null;
    }

    for (const peerId of Array.from(this.peers.keys())) {
      this.closePeer(peerId);
    }
    this.peers.clear();
    this.pendingIce.clear();

    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        track.stop();
      }
      this.localStream = null;
    }

    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }

    this.room = null;
    this.mySessionId = null;
    this.micEnabled = false;
    this.busy = false;
    this.speakingSet.clear();
    this.emit();
  }

  public syncPeers(sessionIds: string[]): void {
    if (!this.room || !this.mySessionId) return;
    const valid = new Set(sessionIds.filter((id) => id !== this.mySessionId));

    for (const existingId of Array.from(this.peers.keys())) {
      if (!valid.has(existingId)) {
        this.closePeer(existingId);
      }
    }

    for (const peerId of valid) {
      if (!this.peers.has(peerId)) {
        const shouldInitiate = this.mySessionId < peerId;
        void this.ensurePeer(peerId, shouldInitiate);
      }
    }
  }

  public async toggleMic(): Promise<void> {
    await this.setMicEnabled(!this.micEnabled);
  }

  public async setMicEnabled(enabled: boolean): Promise<void> {
    if (this.disabledByPlatform) {
      this.micEnabled = false;
      this.error = 'Voice chat disabled by platform settings';
      this.emit();
      return;
    }

    if (!enabled) {
      this.micEnabled = false;
      this.error = null;
      if (this.localStream) {
        for (const track of this.localStream.getAudioTracks()) {
          track.enabled = false;
        }
      }
      if (this.mySessionId) this.speakingSet.delete(this.mySessionId);
      this.room?.send('voice:state', { micEnabled: false });
      this.emit();
      return;
    }

    if (!this.isSupported()) {
      this.error = 'Voice chat not supported in this browser';
      this.emit();
      return;
    }

    this.busy = true;
    this.error = null;
    this.emit();

    try {
      if (!this.localStream) {
        this.localStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
        if (this.mySessionId) {
          this.attachAnalyser(this.mySessionId, this.localStream);
        }
        // Attach local audio track to existing peer connections & renegotiate
        const tracks = this.localStream.getAudioTracks();
        for (const [peerId, pc] of this.peers.entries()) {
          for (const track of tracks) {
            const alreadySending = pc.getSenders().some((s) => s.track?.id === track.id);
            if (!alreadySending) {
              pc.addTrack(track, this.localStream);
            }
          }
          await this.sendOffer(peerId, pc);
        }
      }

      for (const track of this.localStream.getAudioTracks()) {
        track.enabled = true;
      }
      this.micEnabled = true;
      this.room?.send('voice:state', { micEnabled: true });
    } catch {
      this.micEnabled = false;
      this.error = 'Microphone permission denied or unavailable';
    } finally {
      this.busy = false;
      this.emit();
    }
  }

  public togglePeerMute(sessionId: string): void {
    if (this.mutedPeers.has(sessionId)) {
      this.mutedPeers.delete(sessionId);
    } else {
      this.mutedPeers.add(sessionId);
    }
    const audio = this.audioEls.get(sessionId);
    if (audio) {
      audio.muted = this.mutedPeers.has(sessionId);
    }
    this.emit();
  }

  private async ensurePeer(peerId: string, initiate: boolean): Promise<RTCPeerConnection> {
    const existing = this.peers.get(peerId);
    if (existing) return existing;

    const pc = new RTCPeerConnection(RTC_CONFIG);
    this.peers.set(peerId, pc);

    // Ensure audio transceiver exists even before local mic is enabled
    pc.addTransceiver('audio', { direction: 'sendrecv' });

    if (this.localStream) {
      for (const track of this.localStream.getAudioTracks()) {
        pc.addTrack(track, this.localStream);
      }
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate && this.room) {
        this.room.send('voice:signal', {
          to: peerId,
          type: 'ice',
          candidate: ev.candidate.toJSON(),
        });
      }
    };

    pc.ontrack = (ev) => {
      const stream = ev.streams[0] ?? new MediaStream([ev.track]);
      this.attachRemoteAudio(peerId, stream);
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        this.closePeer(peerId);
      }
    };

    if (initiate) {
      await this.sendOffer(peerId, pc);
    }

    return pc;
  }

  private async sendOffer(peerId: string, pc: RTCPeerConnection): Promise<void> {
    if (!this.room || pc.signalingState !== 'stable') return;
    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      this.room.send('voice:signal', {
        to: peerId,
        type: 'offer',
        sdp: pc.localDescription?.toJSON() ?? offer,
      });
    } catch {
      // Ignore transient renegotiation errors
    }
  }

  private async handleSignal(payload: VoiceSignalPayload): Promise<void> {
    if (!this.room || !payload?.from) return;
    const peerId = payload.from;

    try {
      if (payload.type === 'offer' && payload.sdp) {
        const pc = await this.ensurePeer(peerId, false);
        await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        await this.flushPendingIce(peerId, pc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        this.room.send('voice:signal', {
          to: peerId,
          type: 'answer',
          sdp: pc.localDescription?.toJSON() ?? answer,
        });
      } else if (payload.type === 'answer' && payload.sdp) {
        const pc = this.peers.get(peerId);
        if (!pc || pc.signalingState !== 'have-local-offer') return;
        await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        await this.flushPendingIce(peerId, pc);
      } else if (payload.type === 'ice' && payload.candidate) {
        const pc = this.peers.get(peerId);
        if (pc && pc.remoteDescription) {
          await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
        } else {
          const queue = this.pendingIce.get(peerId) ?? [];
          queue.push(payload.candidate);
          this.pendingIce.set(peerId, queue);
        }
      }
    } catch {
      // Ignore malformed or stale signaling packets
    }
  }

  private async flushPendingIce(peerId: string, pc: RTCPeerConnection): Promise<void> {
    const queue = this.pendingIce.get(peerId);
    if (!queue?.length) return;
    this.pendingIce.delete(peerId);
    for (const candidate of queue) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore invalid ICE candidate
      }
    }
  }

  private attachRemoteAudio(peerId: string, stream: MediaStream): void {
    let audio = this.audioEls.get(peerId);
    if (!audio) {
      audio = document.createElement('audio');
      audio.autoplay = true;
      audio.setAttribute('playsinline', 'true');
      audio.style.display = 'none';
      document.body.appendChild(audio);
      this.audioEls.set(peerId, audio);
    }
    audio.srcObject = stream;
    audio.muted = this.mutedPeers.has(peerId);
    void audio.play().catch(() => {});
    this.attachAnalyser(peerId, stream);
  }

  private attachAnalyser(id: string, stream: MediaStream): void {
    try {
      if (!this.audioCtx) {
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!Ctx) return;
        this.audioCtx = new Ctx();
      }
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => {});
      }
      const existing = this.analysers.get(id);
      if (existing) {
        existing.source.disconnect();
        this.analysers.delete(id);
      }
      const source = this.audioCtx.createMediaStreamSource(stream);
      const analyser = this.audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      this.analysers.set(id, { analyser, source });
    } catch {
      // Ignore audio analyser failures
    }
  }

  private startLevelPolling(): void {
    if (this.levelTimer !== null) return;
    const buf = new Uint8Array(128);
    this.levelTimer = window.setInterval(() => {
      let changed = false;
      for (const [id, entry] of this.analysers.entries()) {
        if (id === this.mySessionId && !this.micEnabled) {
          if (this.speakingSet.delete(id)) changed = true;
          continue;
        }
        if (this.mutedPeers.has(id)) {
          if (this.speakingSet.delete(id)) changed = true;
          continue;
        }
        entry.analyser.getByteFrequencyData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i];
        const avg = sum / buf.length;
        const speaking = avg > 14;
        if (speaking && !this.speakingSet.has(id)) {
          this.speakingSet.add(id);
          changed = true;
        } else if (!speaking && this.speakingSet.has(id)) {
          this.speakingSet.delete(id);
          changed = true;
        }
      }
      if (changed) this.emit();
    }, 120);
  }

  private closePeer(peerId: string): void {
    const pc = this.peers.get(peerId);
    if (pc) {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      pc.close();
      this.peers.delete(peerId);
    }
    this.pendingIce.delete(peerId);

    const audio = this.audioEls.get(peerId);
    if (audio) {
      audio.srcObject = null;
      audio.remove();
      this.audioEls.delete(peerId);
    }

    const analyser = this.analysers.get(peerId);
    if (analyser) {
      analyser.source.disconnect();
      this.analysers.delete(peerId);
    }
    this.speakingSet.delete(peerId);
  }
}
