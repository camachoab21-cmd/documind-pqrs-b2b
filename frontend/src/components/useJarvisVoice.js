import { useCallback, useEffect, useRef, useState } from 'react';

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const synth = window.speechSynthesis;
const messages = {
  'not-allowed': 'El navegador no permitió usar el micrófono.',
  'audio-capture': 'No se encontró un micrófono disponible.',
  'no-speech': 'No se detectó voz. Puedes volver a dictar.',
  'network': 'El servicio de dictado del navegador no respondió.',
  'language-not-supported': 'El idioma seleccionado no está disponible en este dispositivo.',
};

export default function useJarvisVoice({ prefs, append, onError, onCommand }) {
  const [stage, setStage] = useState('idle');
  const [audioActive, setAudioActive] = useState(false);
  const [voices, setVoices] = useState([]);
  const recognition = useRef(null);
  const utterance = useRef(null);
  const epoch = useRef(0);
  const boundaryTimer = useRef(null);
  const stop = useCallback(() => {
    epoch.current++;
    if (recognition.current) {
      const item = recognition.current;
      recognition.current = null;
      item.onresult = item.onerror = item.onend = item.onstart = item.onsoundstart = item.onsoundend = null;
      item.abort();
    }
    if (utterance.current) {
      utterance.current.onend = utterance.current.onerror = utterance.current.onboundary = null;
      utterance.current = null;
      synth?.cancel();
    }
    clearTimeout(boundaryTimer.current);
    setAudioActive(false);
    setStage('idle');
  }, []);

  useEffect(() => {
    const update = () => {
      const disponibles = synth?.getVoices() || [];
      const locales = disponibles.filter((v) => v.localService);
      // Windows/Edge no siempre marca las voces del sistema como localService;
      // se usan las locales cuando existen y, si no, las que ofrezca el equipo.
      setVoices(locales.length ? locales : disponibles);
    };
    update();
    synth?.addEventListener('voiceschanged', update);
    const onVisibility = () => { if (document.hidden) stop(); };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      synth?.removeEventListener('voiceschanged', update);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [stop]);

  async function listen(wake = false) {
    stop();
    if (!Recognition) return onError('Este navegador no ofrece dictado por voz.');
    const serial = epoch.current;
    const item = new Recognition();
    try {
      if (wake) {
        if (!('processLocally' in item) || typeof Recognition.available !== 'function') {
          return onError('La activación con JARVIS requiere reconocimiento local en el navegador.');
        }
        const available = await Recognition.available({ langs: [prefs.language], processLocally: true });
        if (serial !== epoch.current) return;
        if (available !== 'available') return onError('El paquete de voz local para este idioma no está disponible.');
        item.processLocally = true;
      }
      item.lang = prefs.language;
      item.continuous = wake;
      item.interimResults = false;
      let awake = false;
      recognition.current = item;
      item.onstart = () => setStage(wake ? 'wake' : 'listening');
      item.onsoundstart = () => setAudioActive(true);
      item.onsoundend = () => setAudioActive(false);
      item.onresult = (event) => {
        for (let i = event.resultIndex; i < event.results.length; i++) {
          if (!event.results[i].isFinal) continue;
          let words = event.results[i][0].transcript.trim();
          if (wake && !awake) {
            const match = /^jarvis\b[\s,:;.!-]*/i.exec(words);
            if (!match) continue;
            words = words.slice(match[0].length);
            awake = true;
            setStage('listening');
          }
          if (words) {
            append(words);
            if (wake) {
              awake = false;
              setStage('wake');
              onCommand?.(words);
            }
          }
        }
      };
      item.onerror = ({ error }) => {
        if (error !== 'aborted') onError(messages[error] || 'El dictado se interrumpió.');
        stop();
      };
      item.onend = () => { recognition.current = null; setAudioActive(false); setStage('idle'); };
      item.start();
    } catch {
      stop();
      onError('No se pudo iniciar el reconocimiento de voz.');
    }
  }

  function speak(text) {
    stop();
    const voice = voices.find((v) => v.voiceURI === prefs.voice && v.lang.startsWith('es')) ||
      voices.find((v) => v.lang === prefs.language) || voices.find((v) => v.lang.startsWith('es')) ||
      voices[0];
    if (!synth || !voice) return onError('Este dispositivo no ofrece síntesis de voz.');
    const item = new SpeechSynthesisUtterance(text);
    item.voice = voice;
    item.lang = voice.lang;
    item.rate = prefs.rate;
    item.volume = prefs.volume;
    item.onstart = () => { if (utterance.current === item) setStage('speaking'); };
    item.onboundary = () => {
      setAudioActive(true);
      clearTimeout(boundaryTimer.current);
      boundaryTimer.current = setTimeout(() => setAudioActive(false), 140);
    };
    item.onend = () => { utterance.current = null; setAudioActive(false); setStage('idle'); };
    item.onerror = ({ error }) => {
      if (error !== 'interrupted' && error !== 'canceled') onError('La lectura de voz se interrumpió.');
      stop();
    };
    utterance.current = item;
    synth.speak(item);
  }
  return { stage, audioActive, speak, listen, stop, voices, canListen: !!Recognition,
    canSpeak: voices.length > 0, canWake: !!Recognition?.available };
}
