import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Mic, MicOff, PhoneOff, Phone, Loader2, Volume2, Bot, BrainCircuit, Zap, Sparkles, ChevronDown, ChevronUp, Square } from 'lucide-react';
import { getLiveAiClient, liveClientHasTools, LIVE_API_MODEL, LIVE_EXTENDED_THINKING_MODEL, type LiveSessionOptions } from '../services/ai';
import { LiveServerMessage, Modality, ThinkingLevel } from '@google/genai';
import { motion, AnimatePresence } from 'motion/react';
import toast from 'react-hot-toast';
import {
  createLiveReconnector,
  liveReconnectMessage,
  liveResilienceConfig,
  withResumeHandle,
  type LiveReconnector,
  type ReconnectStopReason,
} from '../utils/liveSession';
import { createToolsFallback } from '../utils/liveToolsFallback';
import { appendTranscriptChunk, type LiveCallTurn } from '../utils/liveTranscript';
import { locationFromContext } from '../utils/liveLocation';
import { auth } from '../firebase';
import { useLiveSessionGuard } from '../hooks/useLiveSessionGuard';
import { useAuth } from './AuthProvider';
import { useLiveTools } from '../hooks/useLiveTools';
import { getTodayReading } from '../hooks/useTodayWeather';
import { LiveActionCards } from './live/LiveActionCards';
import { expertSeedFrom, openScreenTarget, todayForRequest } from './assistant/assistantView';
import { saveLiveSummary } from '../services/liveSummary';
import type { OpenScreen } from '../constants/assistant';
import type { Tab } from '../nav/tabs';

interface LiveExpertCallProps {
  diagnosisContext: string;
  lang: string;
  locationContext?: string;
  /** Phase 12: a button on a live card opens another tab (the call ends first). */
  onNavigateTab?: (tab: Tab, payload?: { crop: string }) => void;
  /** Phase 12: the "ask an expert" button on a live card hands this seed to the expert request. */
  onRequestExpert?: (seed: { category?: string; crop?: string; diagnosisSummary?: string }) => void;
}

export function LiveExpertCall({ diagnosisContext, lang, locationContext = "Bangladesh", onNavigateTab, onRequestExpert }: LiveExpertCallProps) {
  const { user } = useAuth();
  const [isCalling, setIsCalling] = useState(false);
  const [isRinging, setIsRinging] = useState(false);
  const [isConnected, setIsConnected] = useState(false);
  const [isExtendedThinking, setIsExtendedThinking] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [callStatusRaw, setCallStatus] = useState<'idle' | 'listening' | 'thinking' | 'speaking'>('idle');
  const [audioLevel, setAudioLevel] = useState<number[]>(new Array(32).fill(0));
  const [callDuration, setCallDuration] = useState(0);
  const [liveThinkingText, setLiveThinkingText] = useState<string>('');
  const [showThinkingDetails, setShowThinkingDetails] = useState(false);
  const [userSpeechTranscript, setUserSpeechTranscript] = useState<string>('');
  const [liveTranscription, setLiveTranscription] = useState<string>('');
  
  const isMutedRef = useRef(false);
  const sessionRef = useRef<any>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const outputAudioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const userAnalyserRef = useRef<AnalyserNode | null>(null);
  const silenceStartRef = useRef<number>(Date.now());
  const animationFrameRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextPlayTimeRef = useRef<number>(0);
  const sourceNodesRef = useRef<AudioBufferSourceNode[]>([]);
  const lastAiSpeechEndTimeRef = useRef<number>(0);
  const userSpeakingHangoverRef = useRef<number>(0);
  const sessionIdRef = useRef<number>(0);
  // One number per WebSocket connection inside a call. A reconnect keeps the
  // call (microphone, audio contexts) and bumps this, so late callbacks of the
  // old socket are ignored.
  const connGenRef = useRef<number>(0);
  const reconnectorRef = useRef<LiveReconnector<any> | null>(null);
  const isStartingCallRef = useRef<boolean>(false);
  const isAiTurnInProgressRef = useRef<boolean>(false);
  // True while Gemini 3.8 Live Extended Thinking is still reasoning in the
  // background. `turnComplete` can arrive before the model is actually done,
  // so this keeps the turn open until the model says it is idle.
  const isModelBusyRef = useRef<boolean>(false);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  // Phase 12: what was said, in order (role 'user' is the farmer). The call had
  // no transcript; the live tools read the farmer's words from it and the
  // summary at the end is made from it.
  const turnsRef = useRef<LiveCallTurn[]>([]);

  // Sound effects generator
  const playSystemSound = (type: 'ring' | 'connect' | 'end' | 'hangup') => {
    const ctx = outputAudioContextRef.current || audioContextRef.current;
    if (!ctx) return;
    
    const playTone = (freq: number, duration: number, volume: number = 0.1, ramp: boolean = true) => {
      try {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, ctx.currentTime);
        gain.gain.setValueAtTime(volume, ctx.currentTime);
        if (ramp) {
          gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + duration);
        }
        osc.start();
        osc.stop(ctx.currentTime + duration);
      } catch (e) {
        console.warn("Audio tone failed:", e);
      }
    };

    if (type === 'ring') {
      // European/Standard Ring-back: 400Hz + 450Hz mixed
      playTone(400, 1.2, 0.03);
      playTone(450, 1.2, 0.03);
    } else if (type === 'connect') {
      playTone(880, 0.1, 0.05);
      setTimeout(() => playTone(1320, 0.1, 0.05), 100);
    } else if (type === 'end') {
      playTone(440, 0.3, 0.1);
    } else if (type === 'hangup') {
      // Three rapid "busy" beeps
      for (let i = 0; i < 3; i++) {
        setTimeout(() => playTone(480, 0.15, 0.05, false), i * 300);
      }
    }
  };

  useEffect(() => {
    if (isConnected) {
      timerRef.current = setInterval(() => {
        setCallDuration(prev => prev + 1);
      }, 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
      setCallDuration(0);
    }
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [isConnected]);

  const formatDuration = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const updateVisualizer = () => {
    let aiAvg = 0;
    let aiLevels: number[] = new Array(32).fill(0);
    if (analyserRef.current) {
      const dataArray = new Uint8Array(analyserRef.current.frequencyBinCount);
      analyserRef.current.getByteFrequencyData(dataArray);
      
      const newLevels = [];
      const step = Math.floor(dataArray.length / 32);
      for (let i = 0; i < 32; i++) {
        let sum = 0;
        for (let j = 0; j < step; j++) {
          sum += dataArray[i * step + j];
        }
        newLevels.push(sum / step / 255);
      }
      aiLevels = newLevels;
      aiAvg = newLevels.reduce((a, b) => a + b, 0) / newLevels.length;
    }
    
    let userAvg = 0;
    let userLevels: number[] = new Array(32).fill(0);
    if (userAnalyserRef.current && !isMutedRef.current) {
      const userDataArray = new Uint8Array(userAnalyserRef.current.frequencyBinCount);
      userAnalyserRef.current.getByteFrequencyData(userDataArray);

      const newLevels = [];
      const step = Math.floor(userDataArray.length / 32);
      for (let i = 0; i < 32; i++) {
        let sum = 0;
        for (let j = 0; j < step; j++) {
          sum += userDataArray[i * step + j];
        }
        newLevels.push(sum / step / 255);
      }
      userLevels = newLevels;
      userAvg = newLevels.reduce((a, b) => a + b, 0) / newLevels.length;
    }

    const aiSpeaking = aiAvg > 0.02;
    const userSpeaking = userAvg > 0.01;

    setIsSpeaking(aiSpeaking);

    setCallStatus(prev => {
      if (aiSpeaking) return 'speaking';
      if (userSpeaking) {
        silenceStartRef.current = Date.now();
        return 'listening';
      }
      if (prev === 'listening' && Date.now() - silenceStartRef.current > 1000) {
        return 'thinking';
      }
      if (prev === 'thinking' && Date.now() - silenceStartRef.current > 15000) {
        return 'listening';
      }
      return prev === 'idle' ? 'listening' : prev;
    });

    setAudioLevel(aiSpeaking ? aiLevels : (userSpeaking ? userLevels : new Array(32).fill(0)));

    animationFrameRef.current = requestAnimationFrame(updateVisualizer);
  };

  const startCall = async () => {
    if (isConnected || isCalling || isRinging || isStartingCallRef.current) {
      console.warn("Live call already in progress or ringing. Ignoring duplicate call request.");
      return;
    }
    // Clean up any previous call artifacts first. This must come BEFORE the call
    // takes its number: endCall() also moves sessionIdRef on, so a number taken
    // earlier would already be out of date and every callback of this call (and
    // the check after connect) would treat it as an old call and drop it.
    endCall();
    isStartingCallRef.current = true;
    sessionIdRef.current += 1;
    const currentSessionId = sessionIdRef.current;
    // True once the farmer hung up (or another call started) while this flow was
    // waiting: everything after an `await` must check it before it touches state,
    // refs, the visualizer or a socket, so a stale flow never ends or overwrites
    // a newer call.
    const isStale = () => sessionIdRef.current !== currentSessionId;
    // The audio contexts THIS flow made. endCall() only closes the ones in the
    // refs, and a stale flow never puts its own there, so it closes them itself.
    const ownContexts: AudioContext[] = [];
    const closeOwnContexts = () => {
      for (const ctx of ownContexts) {
        if (ctx.state === 'closed') continue;
        try { void ctx.close().catch(() => {}); } catch (e) {}
      }
      ownContexts.length = 0;
    };
    // A previous call can end mid-reasoning; don't carry a stale busy flag
    // into the new session or the first turn would never release the lock.
    isModelBusyRef.current = false;
    setIsCalling(true);
    setIsRinging(true);

    try {
      // Output AudioContext (24kHz for crystal-clear model speech playback)
      const outputAudioCtx = new (window.AudioContext || (window as any).webkitAudioContext)({
        sampleRate: 24000,
        latencyHint: 'interactive'
      });
      ownContexts.push(outputAudioCtx);
      if (outputAudioCtx.state === 'suspended') {
        await outputAudioCtx.resume();
      }
      if (isStale()) { closeOwnContexts(); return; }
      outputAudioContextRef.current = outputAudioCtx;

      // Input AudioContext (16kHz for microphone capture)
      const inputAudioCtx = new (window.AudioContext || (window as any).webkitAudioContext)({
        sampleRate: 16000,
        latencyHint: 'interactive'
      });
      ownContexts.push(inputAudioCtx);
      if (inputAudioCtx.state === 'suspended') {
        await inputAudioCtx.resume();
      }
      if (isStale()) { closeOwnContexts(); return; }
      audioContextRef.current = inputAudioCtx;

      // Start Ringing Loop (3-4 seconds delay). The ring only plays while this
      // call is still the current one (a newer call must not hear an old ring).
      playSystemSound('ring');
      const ringInterval = setInterval(() => {
        if (!isStale()) playSystemSound('ring');
      }, 2500);

      // Wait for "Ringing" delay to complete for realism
      try {
        await new Promise(resolve => setTimeout(resolve, 4000));
      } finally {
        clearInterval(ringInterval);
      }
      // The farmer hung up while it rang: do not ask for a token (it counts as a
      // live session) and do not open a socket.
      if (isStale()) { closeOwnContexts(); return; }

      // The live token is locked to one model, so pick it before asking for one.
      const selectedLiveModel = isExtendedThinking ? LIVE_EXTENDED_THINKING_MODEL : LIVE_API_MODEL;

      // The server builds and locks the system instruction into the token; the
      // client only sends these small inputs and connects without instructions.
      const liveSessionOptions: LiveSessionOptions = {
        kind: 'voice',
        mode: isExtendedThinking ? 'deep' : 'quick',
        lang: lang === 'bn' ? 'bn' : 'en',
        locationContext,
        diagnosisContext,
      };
      // What the CURRENT token was asked for. A resume (or any other new token)
      // must ask for the same tools setting; the one-time retry without tools
      // (utils/liveToolsFallback) is the only thing that changes it.
      let sessionOptions: LiveSessionOptions = liveSessionOptions;

      let ai: any = null;
      try {
        ai = await getLiveAiClient(selectedLiveModel, liveSessionOptions);
      } catch (err: any) {
        // The call ended or a newer one began while the token was requested: the
        // newer call owns the toasts and the state now.
        if (isStale()) { closeOwnContexts(); return; }
        const errorMsg = String(err?.message || err || '');
        const isKeySuspended = errorMsg.includes('suspended') || errorMsg.includes('API key') || errorMsg.includes('403');
        const isLimitReached = err?.status === 429;
        console.warn("[LiveExpertCall] Live Voice client connection unavailable:", isLimitReached ? "Limit reached" : isKeySuspended ? "Gemini API key inactive/suspended" : "Connection failed");
        toast.error(
          isLimitReached
            ? (lang === 'bn'
                ? "আজকের লাইভ সেশনের সীমা শেষ, অথবা এই সংযোগ থেকে অনেক অনুরোধ এসেছে। ছবি দিয়ে রোগ নির্ণয় ও চ্যাট এখনো চালু আছে; পরে আবার চেষ্টা করুন।"
                : errorMsg)
            : isKeySuspended
            ? (lang === 'bn' 
                ? "জেমিনি এআই কি সাময়িকভাবে স্থগিত বা পরিবর্তিত হয়েছে। .env ফাইলে সক্রিয় GEMINI_API_KEY প্রদান করুন।" 
                : "Gemini API key is suspended or rotated. Please provide an active GEMINI_API_KEY in .env.")
            : (lang === 'bn' 
                ? "ভয়েস কল সার্ভারের সাথে সংযুক্ত হতে পারেনি। অনুগ্রহ করে আবার চেষ্টা করুন।" 
                : "Could not establish secure Live voice session. Please try again.")
        );
        // Hang up cleanly: release the audio contexts and the "starting" flag, or
        // the start button would stay blocked until the page is reloaded.
        endCall();
        return;
      }

      // The token arrived after the farmer hung up: nothing to connect.
      if (isStale()) { closeOwnContexts(); return; }

      if (!ai) {
        throw new Error("Gemini AI instance unavailable");
      }

      const analyser = outputAudioCtx.createAnalyser();
      analyser.fftSize = 64;
      analyserRef.current = analyser;
      analyser.connect(outputAudioCtx.destination);
      
      updateVisualizer();
      nextPlayTimeRef.current = outputAudioCtx.currentTime;

      const liveConfig: any = {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: lang === 'bn' ? "Kore" : "Zephyr" } },
        },
        outputAudioTranscription: {},
        inputAudioTranscription: {},
        // Compression keeps the session from ending after Google's audio
        // limit; resumption lets a dropped or 10-minute connection carry on
        // (see utils/liveSession).
        ...liveResilienceConfig(),
      };

      if (isExtendedThinking) {
        liveConfig.thinkingConfig = {
          thinkingLevel: ThinkingLevel.LOW
        };
      }

      // The model and config the CURRENT connection uses; a reconnect must use
      // the same ones (the fallback below can change both).
      let connectModel: string = selectedLiveModel;
      let connectConfig: any = liveConfig;
      // True once the first connection's `onopen` has opened the microphone. A
      // later connection (a resume, or the retry without tools) then skips that.
      let initStarted = false;

      // One set of callbacks per connection. `isResume` is true for a
      // reconnect, whose `onopen` must not rebuild the microphone pipeline that
      // is still running.
      const makeLiveCallbacks = (connGen: number, isResume: boolean) => ({
        onopen: async () => {
          if (sessionIdRef.current !== currentSessionId || connGenRef.current !== connGen) return;
          // The socket is open: from here a close before the server says anything
          // is a refusal of the setup, which the retry without tools answers (a
          // network failure before this point is not retried).
          toolsFallback.markOpened();
          if (isResume) return;
          initStarted = true;
          reconnector.markConnected();
          setIsConnected(true);
          setIsCalling(false);
          setIsRinging(false);
          isStartingCallRef.current = false;
          setCallStatus('listening');
          playSystemSound('connect');
          
          try {
            const stream = await navigator.mediaDevices.getUserMedia({ 
              audio: {
                channelCount: 1,
                sampleRate: 16000,
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
              }
            });
            // The call ended while the browser asked for the microphone: let it go.
            if (sessionIdRef.current !== currentSessionId) {
              stream.getTracks().forEach(track => track.stop());
              return;
            }
            streamRef.current = stream;

            const source = inputAudioCtx.createMediaStreamSource(stream);
            
            const userAnalyser = inputAudioCtx.createAnalyser();
            userAnalyser.fftSize = 64;
            userAnalyserRef.current = userAnalyser;
            source.connect(userAnalyser);

            const processor = inputAudioCtx.createScriptProcessor(2048, 1, 1);
            processorRef.current = processor;

            // Silent gain node keeps ScriptProcessor alive without echoing mic into speakers
            const muteGain = inputAudioCtx.createGain();
            muteGain.gain.value = 0;
            processor.connect(muteGain);
            muteGain.connect(inputAudioCtx.destination);

            processor.onaudioprocess = (e) => {
              if (isMutedRef.current || sessionIdRef.current !== currentSessionId) return;
              
              const inputData = e.inputBuffer.getChannelData(0);

              // 1. Calculate microphone RMS volume
              let sum = 0;
              for (let i = 0; i < inputData.length; i++) {
                sum += inputData[i] * inputData[i];
              }
              const rms = Math.sqrt(sum / inputData.length);

              const outCtx = outputAudioContextRef.current;
              const isAiPlaying = sourceNodesRef.current.length > 0 || 
                                 (outCtx ? outCtx.currentTime < nextPlayTimeRef.current : false);
              const isAiActive = isAiTurnInProgressRef.current || isAiPlaying;

              // 2. Active User Speech Detection
              const isUserSpeaking = rms > 0.02;
              if (isUserSpeaking) {
                userSpeakingHangoverRef.current = Date.now() + 800;
              }

              // 3. INSTANT BARGE-IN & INTERRUPTION
              // If user speaks deliberately while AI is active -> immediately cut local audio playback!
              if (isAiActive && rms > 0.035) {
                sourceNodesRef.current.forEach(node => {
                  try { node.stop(); } catch (err) {}
                });
                sourceNodesRef.current = [];
                if (outCtx) {
                  nextPlayTimeRef.current = outCtx.currentTime;
                }
                isAiTurnInProgressRef.current = false;
                isModelBusyRef.current = false;
                setCallStatus('listening');
              } else if (isAiPlaying && !isUserSpeaking) {
                // AI is speaking and user is quiet: drop low room leak so AI doesn't echo into itself
                return;
              }

              // 4. Standard PCM 16 conversion
              const pcm16 = new Int16Array(inputData.length);
              for (let i = 0; i < inputData.length; i++) {
                const s = Math.max(-1, Math.min(1, inputData[i]));
                pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
              }
              
              const buffer = new Uint8Array(pcm16.buffer);
              let binary = '';
              for (let i = 0; i < buffer.byteLength; i++) {
                binary += String.fromCharCode(buffer[i]);
              }
              const base64 = btoa(binary);
              
              // sessionRef is empty while a reconnect is in progress, so audio
              // is dropped (not sent to a dead socket) until the new one is up.
              const currentSession = sessionRef.current;
              if (currentSession && sessionIdRef.current === currentSessionId) {
                try {
                  currentSession.sendRealtimeInput({
                    audio: { data: base64, mimeType: 'audio/pcm;rate=16000' }
                  });
                } catch (err) {
                  console.warn("Realtime audio send error:", err);
                }
              }
            };

            source.connect(processor);
          } catch (err) {
            console.error("Microphone access denied:", err);
            // Only end THIS call: a newer one may be running by now.
            if (sessionIdRef.current === currentSessionId) {
              endCall();
              toast.error(
                lang === 'bn'
                  ? 'মাইক্রোফোন চালু করা যায়নি। ফোনের সেটিংসে মাইক্রোফোনের অনুমতি দিয়ে আবার কল করুন।'
                  : 'The microphone could not be started. Allow it in your phone settings and call again.',
                { id: 'call-failed' }
              );
            }
          }
        },
        onmessage: (message: LiveServerMessage) => {
          if (sessionIdRef.current !== currentSessionId || connGenRef.current !== connGen) return;

          // Resume handles and the server's "connection ends soon" notice.
          if (message.sessionResumptionUpdate || message.goAway) {
            reconnector.handleMessage(message);
          }

          // Any message means Gemini accepted the session's configuration: a
          // later drop is no longer a failed start (no retry without tools).
          toolsFallback.markServerMessage();

          // Phase 12: a tool call (or the cancellation of one) carries no audio or text.
          if (liveTools.handleMessage(message)) return;

          // 1. Audio stream playback
          const parts = message.serverContent?.modelTurn?.parts;
          if (parts && parts.length > 0) {
            isAiTurnInProgressRef.current = true;
            for (const part of parts) {
              if (part.inlineData?.data) {
                playAudioChunk(part.inlineData.data);
                setCallStatus('speaking');
              }
            }
          }

          // 2. Separate Thinking thoughts from spoken speech parts
          if (parts && parts.length > 0) {
            for (const part of parts) {
              if ((part as any).thought && part.text) {
                isAiTurnInProgressRef.current = true;
                setCallStatus('thinking');
                setLiveThinkingText(prev => (prev + ' ' + part.text).slice(-1200));
              }
            }
          }

          // 3. Spoken transcription from Live API
          const outputTransText = (message.serverContent as any)?.outputTranscription?.text;
          if (outputTransText && outputTransText.trim().length > 0) {
            appendTranscriptChunk(turnsRef.current, 'model', outputTransText);
            isAiTurnInProgressRef.current = true;
            setLiveTranscription(prev => (prev ? prev + ' ' + outputTransText : outputTransText).slice(-300));
            setCallStatus('speaking');
          }

          const inputTransText = (message.serverContent as any)?.inputTranscription?.text;
          if (inputTransText) {
            appendTranscriptChunk(turnsRef.current, 'user', inputTransText);
            setUserSpeechTranscript(inputTransText);
            setCallStatus('listening');
          }

          // 4. Async reasoning status. With Gemini 3.8 Live Extended Thinking the
          //    model keeps reasoning in the background, so `turnComplete` can
          //    arrive while it is still working. `interactionStatus` is not
          //    declared in the SDK's types, but the SDK copies serverContent
          //    through untouched, so read it defensively off the raw message.
          //    When the field is absent the old behaviour is preserved.
          const rawInteractionStatus = (message.serverContent as any)?.interactionStatus as string | undefined;
          if (rawInteractionStatus) {
            const modelIsBusy = rawInteractionStatus.indexOf('IN_PROGRESS') !== -1;
            isModelBusyRef.current = modelIsBusy;
            if (modelIsBusy) {
              // Still reasoning — hold the turn open and show the thinking state.
              setCallStatus('thinking');
            } else if (sourceNodesRef.current.length === 0 && isAiTurnInProgressRef.current) {
              // The model finished reasoning and has nothing left to send.
              isAiTurnInProgressRef.current = false;
              setCallStatus('listening');
            }
          }

          // 5. Turn Complete handling - naturally release lock
          if (message.serverContent?.turnComplete) {
            if (sourceNodesRef.current.length === 0 && !isModelBusyRef.current) {
              isAiTurnInProgressRef.current = false;
              setCallStatus('listening');
            }
          }
          
          // 6. Interruption handling
          if (message.serverContent?.interrupted) {
            isAiTurnInProgressRef.current = false;
            isModelBusyRef.current = false;
            sourceNodesRef.current.forEach(node => {
              try { node.stop(); } catch (e) {}
            });
            sourceNodesRef.current = [];
            if (outputAudioContextRef.current) {
              nextPlayTimeRef.current = outputAudioContextRef.current.currentTime;
            }
            setCallStatus('listening');
          }
        },
        // An unexpected close or error (not the farmer hanging up, which bumps
        // sessionIdRef first) hands over to the reconnector: it resumes from the
        // latest handle, or gives up with a message and ends the call.
        onclose: () => {
          if (sessionIdRef.current === currentSessionId && connGenRef.current === connGen) {
            // A close before the server said anything is a failed start: one
            // silent retry without tools comes first (see utils/liveToolsFallback).
            if (toolsFallback.handleDrop()) return;
            reconnector.handleClose();
          }
        },
        onerror: (err: any) => {
          if (sessionIdRef.current === currentSessionId && connGenRef.current === connGen) {
            console.error("Live API Error:", err);
            if (toolsFallback.handleDrop()) return;
            reconnector.handleError();
          }
        }
      });

      // Reconnects keep the microphone, audio contexts and timer running; only
      // the WebSocket is replaced.
      const reconnectToastId = 'live-call-reconnect';
      // Drop the old socket. Empty sessionRef first so audio stops going to it,
      // then bump the generation so its late callbacks are ignored.
      const dropOldSocket = () => {
        const old = sessionRef.current;
        // Tool calls still waiting for an answer: tell the old connection they
        // failed before it is closed (a dead socket just throws, which is
        // caught). The resumed session does not get them: it starts from before
        // the call, see liveToolsController.
        if (old) liveTools.failPending(old);
        sessionRef.current = null;
        connGenRef.current += 1;
        try { old?.close(); } catch (e) {}
      };
      // The call cannot go on: tell the farmer and stop cleanly.
      const giveUpCall = (reason: ReconnectStopReason) => {
        toast.dismiss(reconnectToastId);
        toast.error(
          reason === 'limit' || reason === 'resume-cap'
            ? liveReconnectMessage(reason, lang)
            : reason === 'never-connected' && lang !== 'bn'
            ? "Live API connection failed. This might be due to iframe security policies. Please try opening the app in a new tab."
            : liveReconnectMessage('failed', lang),
          { id: 'live-call-disconnected' }
        );
        endCall();
      };
      const reconnector = createLiveReconnector<any, any>({
        connect: (client, handle) => {
          const gen = ++connGenRef.current;
          return client.live.connect({
            model: connectModel,
            config: withResumeHandle(connectConfig, handle),
            callbacks: makeLiveCallbacks(gen, true),
          });
        },
        // A new token counts one more live session against the daily allowance.
        // It asks for the same tools setting as the call's current token.
        getFreshClient: () => getLiveAiClient(connectModel, sessionOptions),
        isCurrent: () => sessionIdRef.current === currentSessionId,
        closeOld: dropOldSocket,
        onReconnecting: () => {
          // Do not mix the old connection's half-spoken turn into the new one.
          isAiTurnInProgressRef.current = false;
          isModelBusyRef.current = false;
          setLiveTranscription('');
          toast.loading(liveReconnectMessage('reconnecting', lang), { id: reconnectToastId });
        },
        onResumed: (session) => {
          if (sessionIdRef.current !== currentSessionId) {
            try { session.close(); } catch (e) {}
            return;
          }
          sessionRef.current = session;
          setCallStatus('listening');
          toast.dismiss(reconnectToastId);
        },
        onGiveUp: giveUpCall,
      });
      reconnectorRef.current = reconnector;

      // Phase 12: if the server refuses the tool lock when the socket opens (the
      // socket opens, then closes before the server says anything), try once more
      // without tools, silently. A failure before the socket opened (offline, a
      // blocked WebSocket) is not a refusal and is not retried. The microphone and
      // timers keep running.
      const toolsFallback = createToolsFallback<any, any>({
        toolsOn: liveClientHasTools(ai),
        isCurrent: () => sessionIdRef.current === currentSessionId,
        closeOld: dropOldSocket,
        getFreshClient: () => {
          // Resumes must ask for the same setting, but only THIS request is the
          // free retry (the server does not charge it, 2 a day).
          sessionOptions = { ...liveSessionOptions, tools: false };
          return getLiveAiClient(connectModel, { ...sessionOptions, retry: true });
        },
        connect: (client) => {
          const gen = ++connGenRef.current;
          return client.live.connect({
            model: connectModel,
            config: connectConfig,
            callbacks: makeLiveCallbacks(gen, initStarted),
          });
        },
        onConnected: (session) => {
          sessionRef.current = session;
          isStartingCallRef.current = false;
        },
        onFailed: (error) => giveUpCall((error as { status?: number } | null)?.status === 429 ? 'limit' : 'never-connected'),
      });

      let activeSession: any = null;
      const firstGen = ++connGenRef.current;
      // The connection number of the socket this flow is waiting for.
      let waitingGen = firstGen;
      try {
        activeSession = await ai.live.connect({
          model: selectedLiveModel,
          config: liveConfig,
          callbacks: makeLiveCallbacks(firstGen, false)
        });
      } catch (connectError) {
        // The call ended (or a newer one began) while the socket was opening: this
        // flow is stale and must not touch the newer call's state.
        if (isStale()) return;
        // The socket's own close or error already started the retry without tools
        // (it moved the connection number on): that retry owns the session now.
        if (connGenRef.current !== waitingGen) return;
        if (isExtendedThinking) {
          console.warn("Live Extended Thinking connection error, falling back to Gemini 3.8 Live Extended:", connectError);
          toast(lang === 'bn'
            ? 'লাইভ এক্সটেন্ডেড মডেলে (Gemini 3.8 Live Extended) কল সংযোগ করা হচ্ছে...'
            : 'Connecting via Gemini 3.8 Live Extended mode...', { icon: '⚡' });
          const fallbackConfig = { ...liveConfig };
          delete fallbackConfig.thinkingConfig;
          // The first token is locked to the extended model and single-use,
          // so the fallback model needs a token of its own.
          const fallbackAi: any = await getLiveAiClient(LIVE_API_MODEL, sessionOptions);
          if (isStale()) return;
          toolsFallback.setToolsOn(liveClientHasTools(fallbackAi));
          const fallbackGen = ++connGenRef.current;
          waitingGen = fallbackGen;
          // A reconnect must use the model and config this connection uses.
          connectModel = LIVE_API_MODEL;
          connectConfig = fallbackConfig;
          try {
            activeSession = await fallbackAi.live.connect({
              model: LIVE_API_MODEL,
              config: fallbackConfig,
              callbacks: makeLiveCallbacks(fallbackGen, false)
            });
          } catch (fallbackError) {
            if (isStale()) return;
            // The retry without tools may already have started (see above).
            if (connGenRef.current !== waitingGen) return;
            // A connect() that throws is a network failure, not a refusal of the
            // tools: no retry without them.
            throw fallbackError;
          }
        } else {
          throw connectError;
        }
      }
      // The call ended while the socket was opening: close the socket that
      // opened and leave the newer call (if any) alone.
      if (isStale()) {
        try { activeSession.close(); } catch (e) {}
        return;
      }
      // The retry without tools took over this connection while it was opening.
      if (connGenRef.current !== waitingGen) {
        try { activeSession.close(); } catch (e) {}
        return;
      }
      sessionRef.current = activeSession;
      isStartingCallRef.current = false;
      
    } catch (error) {
      console.error("Failed to start live call:", error);
      // A stale flow (the farmer hung up, or a newer call began) must not touch
      // the state, the flags or the call of whoever owns them now.
      if (isStale()) {
        closeOwnContexts();
        return;
      }
      endCall();
      toast.error(
        lang === 'bn'
          ? 'কল চালু করা যায়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।'
          : 'The call could not be started. Check your internet connection and try again.',
        { id: 'call-failed' }
      );
    }
  };

  const playAudioChunk = (base64Audio: string) => {
    // The analyser lives on the output context, and a source can only connect
    // inside its own context: the microphone's context would play nothing.
    const audioCtx = outputAudioContextRef.current || audioContextRef.current;
    if (!audioCtx) return;

    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }

    try {
      const binary = atob(base64Audio);
      const pcmData = new Int16Array(binary.length / 2);
      for (let i = 0; i < pcmData.length; i++) {
        const lsb = binary.charCodeAt(i * 2);
        const msb = binary.charCodeAt(i * 2 + 1);
        pcmData[i] = (msb << 8) | lsb;
      }
      
      const audioBuffer = audioCtx.createBuffer(1, pcmData.length, 24000);
      const channelData = audioBuffer.getChannelData(0);
      for (let i = 0; i < pcmData.length; i++) {
        channelData[i] = pcmData[i] / 32768.0;
      }
      
      const source = audioCtx.createBufferSource();
      source.buffer = audioBuffer;
      
      if (analyserRef.current) {
        source.connect(analyserRef.current);
      } else {
        source.connect(audioCtx.destination);
      }
      
      const now = audioCtx.currentTime;
      // CRITICAL FIX: Schedule strictly sequentially for gapless audio.
      // If queue fell behind current time, start at now.
      // NEVER reset nextPlayTime to now when it is ahead, as doing so causes future chunks
      // to play simultaneously over currently playing chunks!
      if (nextPlayTimeRef.current < now) {
        nextPlayTimeRef.current = now;
      }

      const startTime = nextPlayTimeRef.current;
      source.start(startTime);
      nextPlayTimeRef.current = startTime + audioBuffer.duration;
      
      sourceNodesRef.current.push(source);
      source.onended = () => {
        sourceNodesRef.current = sourceNodesRef.current.filter(n => n !== source);
        const ctx = outputAudioContextRef.current || audioContextRef.current;
        if (sourceNodesRef.current.length === 0 && ctx && ctx.currentTime >= nextPlayTimeRef.current - 0.05) {
          // If the model is still reasoning in the background, more audio may
          // still be coming — keep the turn open instead of going idle.
          if (!isModelBusyRef.current) {
            isAiTurnInProgressRef.current = false;
            setCallStatus('listening');
          }
        }
      };
    } catch (err) {
      console.error("Audio chunk playback error:", err);
    }
  };

  const endCall = () => {
    // Phase 12: one short summary line in the Krishi Sathi conversation and one
    // timeline event per call (skipped when the farmer said nothing). The user
    // is read from `auth` because this function can run from a callback made
    // before the guest account existed. Never throws; not awaited.
    const callTurns = turnsRef.current;
    turnsRef.current = [];
    const summaryUser = auth.currentUser ?? user;
    const summaryLang = lang === 'bn' ? 'bn' : 'en';
    // The call is over: its cards, tool calls and actions are forgotten at once
    // (a new call can start). The actions for the summary come back after a "yes"
    // whose save is still in flight has had a moment (at most 2 s) to finish, so
    // hanging up right after tapping "হ্যাঁ" still says "saved".
    void liveTools.closeSession().then((callActions) =>
      saveLiveSummary({
        uid: summaryUser?.uid ?? null,
        lang: summaryLang,
        kind: 'voice',
        turns: callTurns,
        actions: callActions,
        fullName: summaryUser?.displayName ?? undefined,
      }),
    );

    sessionIdRef.current += 1;
    isStartingCallRef.current = false;
    // Cancel any pending reconnect so it cannot reopen a call the farmer ended.
    reconnectorRef.current?.stop();
    reconnectorRef.current = null;
    toast.dismiss('live-call-reconnect');
    if (isConnected) {
      playSystemSound('end');
      setTimeout(() => playSystemSound('hangup'), 200);
    }
    
    setIsCalling(false);
    setIsRinging(false);
    setIsConnected(false);
    setCallStatus('idle');
    setLiveThinkingText('');
    setUserSpeechTranscript('');
    setLiveTranscription('');
    setShowThinkingDetails(false);
    
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      try {
        audioContextRef.current.close();
      } catch (e) {}
      audioContextRef.current = null;
    }
    if (outputAudioContextRef.current && outputAudioContextRef.current.state !== 'closed') {
      try {
        outputAudioContextRef.current.close();
      } catch (e) {}
      outputAudioContextRef.current = null;
    }
    if (sessionRef.current) {
      try {
        if (sessionRef.current.close) sessionRef.current.close();
      } catch (e) {}
      sessionRef.current = null;
    }
    
    sourceNodesRef.current.forEach(node => {
      try { node.stop(); } catch (e) {}
    });
    sourceNodesRef.current = [];
  };

  useEffect(() => {
    return () => {
      endCall();
    };
  }, []);

  // Phase 12: tools in the live call. The server locks the tool list into the
  // token; a call arrives as a message, runs on the server, and a proposal comes
  // back as a yes/no card. Declared AFTER the unmount cleanup above on purpose:
  // React runs cleanups in declaration order, so the call's actions are still
  // there when endCall() reads them for the summary.
  const liveTools = useLiveTools({
    lang: lang === 'bn' ? 'bn' : 'en',
    uid: user?.uid ?? null,
    getSession: () => sessionRef.current,
    getFarmerTurns: () => turnsRef.current,
    location: locationFromContext(locationContext),
    getToday: async () => todayForRequest(await getTodayReading(locationFromContext(locationContext))),
  });
  // The microphone and the paid AI connection stop when the farmer leaves.
  useLiveSessionGuard({
    live: isConnected || isCalling || isRinging,
    lang: lang === 'bn' ? 'bn' : 'en',
    talk: () => turnsRef.current.reduce((sum, turn) => sum + (turn.text?.length ?? 0), 0),
    end: () => endCall(),
  });
  // A tool call that is waiting for its answer shows the existing "thinking" state.
  const callStatus = liveTools.busy && callStatusRaw !== 'speaking' ? 'thinking' : callStatusRaw;

  // A button on a live card opens another screen. The call ends first (its
  // summary is saved), then the app goes there. When this call was given no way
  // to open it, the call carries on instead of ending for nothing.
  const openLiveScreen = (screen: OpenScreen) => {
    if (screen.screen === 'expert_request' && onRequestExpert) {
      endCall();
      onRequestExpert(expertSeedFrom(screen.seed));
      return;
    }
    if (!onNavigateTab) return;
    endCall();
    const target = openScreenTarget(screen);
    onNavigateTab(target.tab, target.payload);
  };

  const toggleMute = () => {
    setIsMuted(prev => {
      const next = !prev;
      isMutedRef.current = next;
      if (streamRef.current) {
        streamRef.current.getAudioTracks().forEach(track => {
          track.enabled = !next;
        });
      }
      return next;
    });
  };

  return (
    <div className="w-full mt-6 mb-4 space-y-3" role="region" aria-label={lang === 'bn' ? 'এআই ভয়েস কল' : 'AI voice call'}>
      <p className="text-sm text-stone-600 dark:text-gray-300 text-center font-medium">
        {lang === 'bn'
          ? 'এটি এআই, মানুষ নয়। মানুষের পরামর্শের জন্য \'বিশেষজ্ঞ\' সেবায় যান।'
          : 'This is an AI, not a person. For a human, use the Expert service.'}
      </p>
      {!isConnected && !isCalling ? (
        <div className="space-y-3">
          {/* Simplified Consultation Mode Switch */}
          <div className="bg-slate-900/90 dark:bg-slate-900/90 border border-slate-700/60 rounded-2xl p-3 backdrop-blur-md">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className={`p-2 rounded-xl shrink-0 transition-colors ${
                  isExtendedThinking ? 'bg-purple-500/20 text-purple-300 border border-purple-500/40' : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                }`}>
                  {isExtendedThinking ? <BrainCircuit className="w-4 h-4" /> : <Zap className="w-4 h-4" />}
                </div>
                <div className="min-w-0">
                  <span className="text-xs font-bold text-white block">
                    {isExtendedThinking 
                      ? (lang === 'bn' ? 'গভীর রোগ ও প্যাথলজি মোড' : 'Deep Clinical Pathology Mode')
                      : (lang === 'bn' ? 'দ্রুত ভয়েস কল (বাগান, ইনডোর ও সার্বিক উদ্ভিদ)' : 'Fast Voice Call (Gardens, Houseplants & Plants)')}
                  </span>
                  <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                    {isExtendedThinking 
                      ? (lang === 'bn' ? 'সুপার স্পেশালাইজড: জটিল ফসলি রোগের বিশদ বৈজ্ঞানিক ব্যবচ্ছেদ ও নিখুঁত সমাধান' : 'Super specialized: Clinical plant pathology & precision differential diagnosis')
                      : (lang === 'bn' ? 'বিস্তৃত পরিধি: ছাদ বাগান, ইনডোর গাছ বাছাই, টবের মাটি ও তাৎক্ষণিক সহজ পরামর্শ' : 'Broad scope: Rooftop gardens, indoor plant buying, potting mix & instant tips')}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsExtendedThinking(!isExtendedThinking)}
                className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                  isExtendedThinking ? 'bg-purple-600' : 'bg-gray-700'
                }`}
                role="switch"
                aria-checked={isExtendedThinking}
              >
                <span
                  className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                    isExtendedThinking ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* Quick Topic Guide Chips */}
            <div className="flex flex-wrap gap-1.5 mt-2.5 pt-2 border-t border-slate-800">
              <span className="text-[11px] px-2 py-0.5 rounded-md bg-slate-800 text-emerald-300 border border-slate-700/60">
                {lang === 'bn' ? '🌱 ছাদ ও বারান্দা বাগান' : '🌱 Rooftop & Balcony'}
              </span>
              <span className="text-[11px] px-2 py-0.5 rounded-md bg-slate-800 text-emerald-300 border border-slate-700/60">
                {lang === 'bn' ? '🪴 ইনডোর গাছ বাছাই' : '🪴 Indoor Plants to Buy'}
              </span>
              <span className="text-[11px] px-2 py-0.5 rounded-md bg-slate-800 text-emerald-300 border border-slate-700/60">
                {lang === 'bn' ? '🌿 টবের মাটি ও সার' : '🌿 Potting Mix & Care'}
              </span>
              <span className="text-[11px] px-2 py-0.5 rounded-md bg-slate-800 text-emerald-300 border border-slate-700/60">
                {lang === 'bn' ? '🌾 ফসলি রোগবালাই' : '🌾 Crop Advisory'}
              </span>
            </div>
          </div>

          <motion.button
            type="button"
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            onClick={startCall}
            aria-label={lang === 'bn' ? 'এআই ভয়েস কল শুরু করুন' : 'Start AI voice call'}
            className={`w-full flex flex-col items-center justify-center space-y-2 p-6 rounded-3xl shadow-xl transition-all cursor-pointer relative overflow-hidden group focus:ring-4 outline-none ${
              isExtendedThinking
                ? 'bg-gradient-to-br from-purple-700 via-indigo-800 to-emerald-900 text-white shadow-purple-950/30 border border-purple-500/40 focus:ring-purple-400'
                : 'bg-gradient-to-br from-green-600 to-emerald-800 text-white shadow-green-900/20 border border-green-500/30 focus:ring-green-400'
            }`}
          >
            <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/cubes.png')] opacity-10"></div>
            <div className="bg-white/20 p-4 rounded-full group-hover:scale-110 transition-transform shadow-inner relative" aria-hidden="true">
              <motion.span 
                className="absolute -inset-1 rounded-full border border-white/30 pointer-events-none"
                animate={{ scale: [1, 1.35], opacity: [0.6, 0] }}
                transition={{ duration: 2.2, repeat: Infinity, ease: "easeOut" }}
              />
              <Phone className="w-8 h-8 text-white relative z-10" />
            </div>
            <span className="font-black uppercase tracking-widest text-lg lg:text-xl drop-shadow-sm">
              {lang === 'bn' ? 'ভয়েস কল শুরু করুন' : 'Start Voice Chat'}
            </span>
            <span className="text-green-100 text-xs font-medium">
              {lang === 'bn' 
                ? (isExtendedThinking ? 'এআই ভয়েস সহকারীর সাথে গভীর রোগ-বিশ্লেষণ' : 'ছাদ বাগান, ইনডোর গাছ বা ফসল নিয়ে সরাসরি কথা বলুন') 
                : (isExtendedThinking ? 'Deep plant disease analysis with AI voice assistant' : 'Ask about rooftop gardens, indoor plants, or crops')}
            </span>
          </motion.button>
        </div>
      ) : (
        <motion.div 
          initial={{ opacity: 0, y: 10, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          className="bg-gray-950 rounded-[40px] p-8 w-full shadow-2xl border border-white/5 relative overflow-hidden min-h-[500px] flex flex-col items-center justify-between"
          role="dialog"
          aria-modal="false"
          aria-labelledby="expert-call-title"
        >
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,rgba(34,197,94,0.15),transparent)] pointer-events-none"></div>
          <div className="absolute inset-0 bg-black/40 backdrop-blur-3xl pointer-events-none"></div>

          <div className="flex flex-col items-center space-y-2 relative z-10 w-full pt-10">
            <motion.div 
              initial={{ scale: 0.9 }}
              animate={
                callStatus === 'listening'
                  ? { 
                      scale: [1, 1.04, 1], 
                      boxShadow: [
                        "0 0 25px rgba(34,197,94,0.3)", 
                        "0 0 45px rgba(34,197,94,0.6)", 
                        "0 0 25px rgba(34,197,94,0.3)"
                      ] 
                    }
                  : callStatus === 'thinking'
                  ? { 
                      scale: [1, 0.97, 1], 
                      boxShadow: [
                        "0 0 20px rgba(45,212,191,0.3)", 
                        "0 0 40px rgba(99,102,241,0.6)", 
                        "0 0 20px rgba(45,212,191,0.3)"
                      ] 
                    }
                  : { scale: 1, boxShadow: "0 0 40px rgba(34,197,94,0.3)" }
              }
              transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }}
              className="w-24 h-24 rounded-full bg-gradient-to-tr from-green-500 to-emerald-400 p-1 mb-4 relative"
            >
              <div className="w-full h-full rounded-full bg-gray-900 flex items-center justify-center overflow-hidden relative">
                <Bot className="w-12 h-12 text-green-500" />
                {callStatus === 'thinking' && (
                  <motion.div 
                    className="absolute inset-0 bg-teal-500/10"
                    animate={{ opacity: [0.2, 0.6, 0.2] }}
                    transition={{ duration: 1, repeat: Infinity, ease: "easeInOut" }}
                  />
                )}
              </div>
            </motion.div>
            
            <div className="text-center">
              <h4 id="expert-call-title" className="text-white font-black text-3xl tracking-tight mb-1">
                {lang === 'bn' ? 'এআই ভয়েস সহকারী' : 'AI voice assistant'}
              </h4>
              <p className="text-green-500/80 text-sm font-medium tracking-widest uppercase flex items-center justify-center space-x-2">
                <span className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></span>
                <span>
                  {isConnected 
                    ? formatDuration(callDuration) 
                    : isRinging 
                      ? (lang === 'bn' ? 'রিং হচ্ছে...' : 'Ringing...') 
                      : (lang === 'bn' ? 'সংযুক্ত করা হচ্ছে...' : 'Connecting...')}
                </span>
              </p>
              <p className="text-gray-400 text-[11px] mt-1.5 max-w-xs mx-auto">
                {lang === 'bn' 
                  ? 'এআই ভয়েস সহকারী • মানুষের পরামর্শের জন্য সরকারি কৃষি হটলাইন ১৬১২৩' 
                  : 'AI Voice Assistant • For a human advisor, call the government Krishi Hotline 16123'}
              </p>

              {/* Active Model Indicator Badge */}
              <div className="flex items-center justify-center gap-2 mt-2.5">
                <div className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold border backdrop-blur-md shadow-sm ${
                  isExtendedThinking
                    ? 'bg-purple-950/70 border-purple-500/40 text-purple-200'
                    : 'bg-emerald-950/70 border-emerald-500/40 text-emerald-300'
                }`}>
                  {isExtendedThinking ? <BrainCircuit className="w-3.5 h-3.5 text-purple-400" /> : <Zap className="w-3.5 h-3.5 text-emerald-400" />}
                  <span>
                    {isExtendedThinking 
                      ? (lang === 'bn' ? 'মডেল: Gemini 3.8 Live Extended Thinking' : 'Model: Gemini 3.8 Live Extended Thinking')
                      : (lang === 'bn' ? 'মডেল: Gemini 3.8 Live (ফাস্ট অডিও)' : 'Model: Gemini 3.8 Live (Fast Audio)')
                    }
                  </span>
                </div>
              </div>

              {/* Real-time Extended Thinking Inspector */}
              {isExtendedThinking && (liveThinkingText || callStatus === 'thinking') && (
                <div className="w-full max-w-md mx-auto mt-3 bg-purple-950/50 border border-purple-500/40 rounded-2xl p-3 backdrop-blur-md text-left shadow-lg">
                  <button
                    type="button"
                    onClick={() => setShowThinkingDetails(!showThinkingDetails)}
                    className="w-full flex items-center justify-between text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-2 h-2 rounded-full bg-purple-400 animate-ping shrink-0" />
                      <span className="text-[11px] font-bold text-purple-200 uppercase tracking-wider truncate">
                        {lang === 'bn' ? '🧠 লাইভ এগ্রোনমিক যুক্তি ও রোগ বিশ্লেষণ...' : '🧠 Live Agronomic Reasoning & Pathology...'}
                      </span>
                    </div>
                    {showThinkingDetails ? <ChevronUp className="w-4 h-4 text-purple-300 shrink-0" /> : <ChevronDown className="w-4 h-4 text-purple-300 shrink-0" />}
                  </button>
                  <AnimatePresence>
                    {showThinkingDetails && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        className="mt-2 text-[11px] text-purple-100/95 font-mono bg-purple-900/40 p-2.5 rounded-xl border border-purple-500/30 max-h-32 overflow-y-auto leading-relaxed"
                      >
                        {liveThinkingText || (lang === 'bn' ? 'লক্ষণ, মাটি ও আবহাওয়া ডাটা তুলনা করা হচ্ছে...' : 'Comparing symptoms, soil profile, and meteorological stress...')}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )}

              {/* Real-time Spoken Subtitles Preview */}
              {(userSpeechTranscript || liveTranscription) && (
                <div className="w-full max-w-md mx-auto mt-2.5 space-y-1.5">
                  {userSpeechTranscript && (
                    <div className="text-left bg-sky-950/60 border border-sky-500/30 rounded-xl px-3 py-1.5 text-[11px] text-sky-200 flex items-start gap-1.5">
                      <span className="font-bold shrink-0 text-sky-300">{lang === 'bn' ? '🗣️ আপনি:' : '🗣️ You:'}</span>
                      <span className="italic">{userSpeechTranscript}</span>
                    </div>
                  )}
                  {liveTranscription && (
                    <div className="text-left bg-emerald-950/60 border border-emerald-500/30 rounded-xl px-3 py-1.5 text-[11px] text-emerald-200 flex items-start gap-1.5">
                      <span className="font-bold shrink-0 text-emerald-300">{lang === 'bn' ? '🤖 এআই:' : '🤖 AI:'}</span>
                      <span>{liveTranscription}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Phase 12: yes/no cards and "open this screen" buttons from the live
              tools. They sit IN the flow, between the header (title, status,
              the "thinking details" toggle, subtitles) and the controls, so they
              can never cover the toggle or the stop, mic and hang-up buttons on
              a short panel; the panel grows by the height of the cards instead,
              and the decorative level bars below make room (h-24). */}
          <LiveActionCards
            uid={user?.uid ?? null}
            lang={lang === 'bn' ? 'bn' : 'en'}
            cards={liveTools.cards}
            onDismiss={liveTools.dismissCard}
            onCardEnd={liveTools.recordOutcome}
            onCardSaving={liveTools.trackSave}
            onOpenScreen={openLiveScreen}
            className="relative z-20 w-full shrink-0 my-3"
          />

          <div className={`relative flex items-center justify-center w-full relative z-10 ${liveTools.cards.length > 0 ? 'h-24' : 'h-48'}`} aria-hidden="true">
            <div className="flex items-center justify-center gap-1 w-full max-w-sm px-4">
              {audioLevel.map((level, i) => (
                <motion.div
                  key={i}
                  animate={{ 
                    height: isCalling ? (8 + Math.sin(Date.now()/100 + i) * 4) : Math.max(4, level * 120),
                    opacity: isCalling ? (0.2 + Math.sin(Date.now()/200 + i) * 0.1) : (level > 0 ? 1 : 0.2)
                  }}
                  transition={{ type: 'spring', stiffness: 300, damping: 20 }}
                  className={`w-1 rounded-full ${callStatus === 'speaking' ? 'bg-green-500' : 'bg-indigo-500'}`}
                />
              ))}
            </div>
          </div>

          <div className="w-full flex flex-col items-center space-y-8 relative z-10 pb-6">
            <div className="flex flex-col items-center">
              {/* Instant Stop / Interrupt Button during AI speaking or thinking */}
              <AnimatePresence>
                {(callStatus === 'speaking' || isAiTurnInProgressRef.current) && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.85, y: -6 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.85, y: -6 }}
                    className="mb-2"
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        isAiTurnInProgressRef.current = false;
                        isModelBusyRef.current = false;
                        sourceNodesRef.current.forEach(node => {
                          try { node.stop(); } catch (err) {}
                        });
                        sourceNodesRef.current = [];
                        if (outputAudioContextRef.current) {
                          nextPlayTimeRef.current = outputAudioContextRef.current.currentTime;
                        }
                        setCallStatus('listening');
                        toast(lang === 'bn' ? 'এআই থামানো হয়েছে' : 'AI speech stopped', { duration: 1200, icon: '✋' });
                      }}
                      className="flex items-center gap-2 px-4 py-1.5 rounded-full bg-red-600 hover:bg-red-500 text-white font-bold text-xs uppercase tracking-wider shadow-lg shadow-red-900/60 backdrop-blur-md border border-red-400 active:scale-95 transition-all cursor-pointer animate-pulse"
                    >
                      <Square className="w-3.5 h-3.5 fill-current" />
                      <span>{lang === 'bn' ? 'থামুন (ইন্টারাপ্ট)' : 'Stop / Interrupt'}</span>
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>

              <p className={`text-xs uppercase tracking-[0.2em] font-black transition-colors duration-500 ${isCalling || callStatus === 'thinking' ? 'text-green-400 animate-pulse' : 'text-gray-400'}`}>
                {isRinging
                  ? (lang === 'bn' ? 'এআই ভয়েস সহকারীকে কল করা হচ্ছে...' : 'Ringing AI voice assistant...')
                  : isCalling 
                    ? (lang === 'bn' ? 'রাউটিং কল...' : 'Routing Call...') 
                    : callStatus === 'thinking' 
                      ? (lang === 'bn' ? 'সারাংশ খোঁজা হচ্ছে...' : 'Consulting Database...') 
                      : callStatus === 'speaking' 
                        ? (lang === 'bn' ? 'এআই ভয়েস সহকারী কথা বলছে' : 'AI voice assistant speaking')
                        : callStatus === 'listening' 
                          ? (lang === 'bn' ? 'আপনার কথা শোনা হচ্ছে' : 'Listening to you') 
                          : (lang === 'bn' ? 'সংযুক্ত' : 'Connected')}
              </p>
            </div>

            <div className="flex items-center justify-center space-x-12">
              <div className="flex flex-col items-center space-y-3">
                <div className="relative flex items-center justify-center">
                  {/* Subtle motion animations when AI is listening */}
                  {!isMuted && callStatus === 'listening' && (
                    <>
                      <motion.span
                        className="absolute -inset-3.5 rounded-full border border-emerald-400/50 pointer-events-none"
                        animate={{
                          scale: [1, 1.45],
                          opacity: [0.7, 0]
                        }}
                        transition={{
                          duration: 1.8,
                          repeat: Infinity,
                          ease: "easeOut"
                        }}
                      />
                      <motion.span
                        className="absolute -inset-1.5 rounded-full bg-emerald-500/20 pointer-events-none"
                        animate={{
                          scale: [1, 1.25],
                          opacity: [0.5, 0]
                        }}
                        transition={{
                          duration: 1.8,
                          delay: 0.35,
                          repeat: Infinity,
                          ease: "easeOut"
                        }}
                      />
                    </>
                  )}

                  {/* Subtle motion animations when AI is processing / thinking */}
                  {!isMuted && callStatus === 'thinking' && (
                    <>
                      <motion.span
                        className="absolute -inset-3 rounded-full border-2 border-dashed border-teal-400/70 pointer-events-none"
                        animate={{ rotate: 360 }}
                        transition={{ duration: 3.2, repeat: Infinity, ease: "linear" }}
                      />
                      <motion.span
                        className="absolute -inset-1 rounded-full bg-gradient-to-tr from-teal-400/20 via-emerald-400/10 to-indigo-500/25 blur-sm pointer-events-none"
                        animate={{
                          opacity: [0.35, 0.8, 0.35],
                          scale: [0.98, 1.04, 0.98]
                        }}
                        transition={{ duration: 1.5, repeat: Infinity, ease: "easeInOut" }}
                      />
                    </>
                  )}

                  <motion.button
                    type="button"
                    onClick={toggleMute}
                    disabled={isCalling}
                    aria-pressed={isMuted}
                    aria-label={
                      isMuted
                        ? (lang === 'bn' ? 'মাইক্রোফোন চালু করুন' : 'Unmute microphone')
                        : callStatus === 'listening'
                          ? (lang === 'bn' ? 'এআই আপনার কথা শুনছে - মাইক্রোফোন বন্ধ করতে চাপুন' : 'AI is listening - tap to mute')
                          : callStatus === 'thinking'
                            ? (lang === 'bn' ? 'এআই উত্তর প্রসেসিং করছে - মিউট করতে চাপুন' : 'AI is processing - tap to mute')
                            : (lang === 'bn' ? 'মাইক্রোফোন মিউট করুন' : 'Mute microphone')
                    }
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.94 }}
                    animate={
                      isMuted
                        ? { scale: 1, boxShadow: "0 0 0px rgba(0,0,0,0)" }
                        : callStatus === 'listening'
                        ? {
                            scale: [1, 1.05, 1],
                            boxShadow: [
                              "0 0 15px rgba(16, 185, 129, 0.25)",
                              "0 0 35px rgba(16, 185, 129, 0.55)",
                              "0 0 15px rgba(16, 185, 129, 0.25)"
                            ]
                          }
                        : callStatus === 'thinking'
                        ? {
                            scale: [1, 0.97, 1],
                            boxShadow: [
                              "0 0 15px rgba(45, 212, 191, 0.25)",
                              "0 0 32px rgba(99, 102, 241, 0.5)",
                              "0 0 15px rgba(45, 212, 191, 0.25)"
                            ]
                          }
                        : { scale: 1, boxShadow: "0 0 10px rgba(255,255,255,0.05)" }
                    }
                    transition={{
                      duration: callStatus === 'thinking' ? 1.5 : 2,
                      repeat: (!isMuted && (callStatus === 'listening' || callStatus === 'thinking')) ? Infinity : 0,
                      ease: "easeInOut"
                    }}
                    className={`p-6 rounded-full transition-colors duration-300 border-2 relative z-10 ${
                      isMuted 
                        ? 'bg-red-500/10 border-red-500/50 text-red-500' 
                        : callStatus === 'listening'
                          ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                          : callStatus === 'thinking'
                            ? 'bg-teal-500/15 border-teal-300 text-teal-200'
                            : 'bg-white/5 border-white/10 text-white hover:bg-white/10'
                    }`}
                  >
                    {isMuted ? (
                      <MicOff className="w-8 h-8" />
                    ) : (
                      <div className="relative">
                        <Mic className="w-8 h-8" />
                        {callStatus === 'listening' && (
                          <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-emerald-400 rounded-full animate-ping" />
                        )}
                        {callStatus === 'thinking' && (
                          <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-teal-300 rounded-full animate-pulse" />
                        )}
                      </div>
                    )}
                  </motion.button>
                </div>

                <div className="flex flex-col items-center">
                  <span className="text-[11px] uppercase font-black tracking-widest text-gray-500">
                    {isMuted ? (lang === 'bn' ? 'আনমিউট' : 'Unmute') : (lang === 'bn' ? 'মিউট' : 'Mute')}
                  </span>
                  {!isMuted && (callStatus === 'listening' || callStatus === 'thinking') && (
                    <motion.span 
                      initial={{ opacity: 0, y: 2 }}
                      animate={{ opacity: 1, y: 0 }}
                      className={`text-[11px] font-bold tracking-wider uppercase mt-1 flex items-center gap-1.5 ${
                        callStatus === 'listening' ? 'text-emerald-400' : 'text-teal-300'
                      }`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${callStatus === 'listening' ? 'bg-emerald-400 animate-pulse' : 'bg-teal-300 animate-ping'}`} />
                      {callStatus === 'listening' 
                        ? (lang === 'bn' ? 'শুনছে...' : 'Listening...')
                        : (lang === 'bn' ? 'প্রসেসিং...' : 'Processing...')}
                    </motion.span>
                  )}
                </div>
              </div>
              
              <div className="flex flex-col items-center space-y-3">
                <button
                  type="button"
                  onClick={endCall}
                  className="p-8 rounded-full bg-red-600 text-white hover:bg-red-500 transition-all transform active:scale-90 shadow-[0_0_40px_rgba(239,68,68,0.3)] border-4 border-red-600/20"
                >
                  <PhoneOff className="w-10 h-10" />
                </button>
                <span className="text-[11px] uppercase font-black tracking-widest text-red-500/70">
                  {lang === 'bn' ? 'কল কাটুন' : 'End Call'}
                </span>
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </div>
  );
}
