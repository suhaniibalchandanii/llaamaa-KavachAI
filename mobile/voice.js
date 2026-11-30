import {Audio} from 'expo-av';
import * as Speech from 'expo-speech';
import * as FileSystem from 'expo-file-system';
import {Platform} from 'react-native';

export const web = Platform.OS === 'web';
export const api = web ? '' : (process.env.EXPO_PUBLIC_API_URL || 'http://10.0.2.2:3000');

export const languages = [
  {id: 'en', label: 'English', locale: 'en-IN', aliases: /english|अंग्रेजी|ஆங்கிலம்|ఇంగ్లీష్/i},
  {id: 'hi', label: 'हिन्दी', locale: 'hi-IN', aliases: /hindi|हिंदी|हिन्दी/i},
  {id: 'mix', label: 'Hinglish', locale: 'hi-IN', aliases: /hinglish|हिंग्लिश/i},
  {id: 'ta', label: 'தமிழ்', locale: 'ta-IN', aliases: /tamil|தமிழ்/i},
  {id: 'te', label: 'తెలుగు', locale: 'te-IN', aliases: /telugu|తెలుగు/i},
];

export const prompts = {
  en: {
    start: 'Which language would you like to speak in?',
    contact: 'Add a trusted contact so you can check who called.',
    high: 'This call may be suspicious. Verify the caller before sending money.',
    uncertain: 'I am unsure. Call the person on a number you already know.',
    low: 'I heard few warning signs. If you are unsure, use the saved number.',
    verify: 'I cannot confirm their identity. Should I call the saved number?',
    post: 'Would you like to block or report the suspicious number?',
    repeat: 'I did not catch that. Please try again or use the buttons.',
  },
  hi: {
    start: 'आप किस भाषा में बात करना चाहेंगे?',
    contact: 'पहचान जाँचने के लिए किसी भरोसेमंद व्यक्ति का नंबर सेव करें।',
    high: 'यह कॉल संदिग्ध हो सकती है। पैसे भेजने से पहले पहचान की पुष्टि करें।',
    uncertain: 'मैं पक्के तौर पर नहीं कह सकती। सेव किए हुए नंबर पर कॉल करें।',
    low: 'कम चेतावनी संकेत मिले। शक हो तो सेव किए नंबर पर कॉल करें।',
    verify: 'मैं पुष्टि नहीं कर पा रही हूँ। क्या मैं सेव किए हुए नंबर पर कॉल लगाऊँ?',
    post: 'क्या आप संदिग्ध नंबर को ब्लॉक या रिपोर्ट करना चाहते हैं?',
    repeat: 'मैं समझ नहीं पाई। फिर से कहें या बटन दबाएँ।',
  },
  mix: {
    start: 'Aap kis language mein baat karna chahenge?',
    contact: 'Verify karne ke liye ek trusted contact add karein.',
    high: 'Yeh call suspicious ho sakti hai. Paise bhejne se pehle identity verify karein.',
    uncertain: 'Main sure nahi hoon. Saved number par call karein.',
    low: 'Kam warning signs mile. Doubt ho toh saved number use karein.',
    verify: 'Main confirm nahi kar pa rahi hoon. Kya main saved number par call lagaun?',
    post: 'Kya aap suspicious number ko block ya report karna chahenge?',
    repeat: 'Samajh nahi aaya. Dobara boliye ya button use karein.',
  },
  ta: {
    start: 'நீங்கள் எந்த மொழியில் பேச விரும்புகிறீர்கள்?',
    contact: 'அடையாளத்தைச் சரிபார்க்க நம்பகமான எண்ணைச் சேமியுங்கள்.',
    high: 'இந்த அழைப்பு சந்தேகமாக உள்ளது. பணம் அனுப்பும் முன் அடையாளத்தைச் சரிபாருங்கள்.',
    uncertain: 'என்னால் உறுதி செய்ய முடியவில்லை. சேமித்த எண்ணை அழையுங்கள்.',
    low: 'சில எச்சரிக்கை அறிகுறிகளே உள்ளன. சந்தேகம் இருந்தால் சேமித்த எண்ணை அழையுங்கள்.',
    verify: 'அடையாளத்தை உறுதிப்படுத்த முடியவில்லை. சேமித்த எண்ணை அழைக்கவா?',
    post: 'சந்தேக எண்ணைத் தடுக்கவா அல்லது புகாரளிக்கவா?',
    repeat: 'புரியவில்லை. மீண்டும் சொல்லுங்கள் அல்லது பொத்தான்களைப் பயன்படுத்துங்கள்.',
  },
  te: {
    start: 'మీరు ఏ భాషలో మాట్లాడాలనుకుంటున్నారు?',
    contact: 'గుర్తింపును తనిఖీ చేయడానికి నమ్మకమైన నంబర్‌ను సేవ్ చేయండి.',
    high: 'ఈ కాల్ అనుమానాస్పదంగా ఉంది. డబ్బు పంపే ముందు గుర్తింపును నిర్ధారించుకోండి.',
    uncertain: 'నేను నిర్ధారించలేను. సేవ్ చేసిన నంబర్‌కు కాల్ చేయండి.',
    low: 'కొన్ని హెచ్చరిక సంకేతాలు మాత్రమే ఉన్నాయి. అనుమానం ఉంటే సేవ్ చేసిన నంబర్‌కు కాల్ చేయండి.',
    verify: 'నేను గుర్తింపును నిర్ధారించలేను. సేవ్ చేసిన నంబర్‌కు కాల్ చేయనా?',
    post: 'అనుమానాస్పద నంబర్‌ను బ్లాక్ చేయాలా లేదా రిపోర్ట్ చేయాలా?',
    repeat: 'అర్థం కాలేదు. మళ్లీ చెప్పండి లేదా బటన్లను వాడండి.',
  },
};

export function speak(text, locale) {
  Speech.stop();
  Speech.speak(text, {language: locale, rate: 0.9});
}

function wav(samples, rate) {
  const bytes = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(bytes);
  const tag = (offset, label) => [...label].forEach((letter, index) => view.setUint8(offset + index, letter.charCodeAt(0)));
  tag(0, 'RIFF');
  view.setUint32(4, bytes.byteLength - 8, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, index) => {
    view.setInt16(44 + 2 * index, Math.max(-1, Math.min(1, sample)) * 32767, true);
  });
  return new Blob([bytes], {type: 'audio/wav'});
}

async function monitor(stream, onWindow) {
  if (!onWindow || !globalThis.AudioContext) return () => {};
  const context = new AudioContext();
  try {
    await context.audioWorklet.addModule('/kavach-rolling.js');
    const source = context.createMediaStreamSource(stream);
    const processor = new AudioWorkletNode(context, 'kavach-rolling', {numberOfOutputs: 0});
    processor.port.onmessage = ({data}) => onWindow(wav(data, context.sampleRate));
    source.connect(processor);
    await context.resume();
    return () => {
      processor.port.onmessage = null;
      source.disconnect();
      context.close().catch(() => {});
    };
  } catch {
    context.close().catch(() => {});
    return () => {};
  }
}

export async function beginRecording(onWindow) {
  if (web) {
    if (!navigator.mediaDevices?.getUserMedia || !globalThis.MediaRecorder) {
      throw new Error('Microphone requires a supported browser on HTTPS or localhost.');
    }
    const stream = await navigator.mediaDevices.getUserMedia({audio: true});
    try {
      const recorder = new MediaRecorder(stream);
      const chunks = [];
      recorder.ondataavailable = ({data}) => { if (data.size) chunks.push(data); };
      recorder.start();
      const endMonitor = await monitor(stream, onWindow);
      return () => new Promise((resolve, reject) => {
        endMonitor();
        recorder.onstop = () => {
          stream.getTracks().forEach(track => track.stop());
          resolve(new Blob(chunks, {type: recorder.mimeType}));
        };
        recorder.onerror = () => {
          stream.getTracks().forEach(track => track.stop());
          reject(new Error('The microphone recording failed.'));
        };
        recorder.stop();
      });
    } catch (error) {
      stream.getTracks().forEach(track => track.stop());
      throw error;
    }
  }
  const permission = await Audio.requestPermissionsAsync();
  if (!permission.granted) throw new Error('Allow microphone access to record audio.');
  await Audio.setAudioModeAsync({allowsRecordingIOS: true, playsInSilentModeIOS: true});
  const {recording} = await Audio.Recording.createAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
  return async () => {
    try {
      await recording.stopAndUnloadAsync();
      return recording.getURI();
    } finally {
      await Audio.setAudioModeAsync({allowsRecordingIOS: false, playsInSilentModeIOS: true});
    }
  };
}

export async function request(path, body) {
  const options = body instanceof FormData
    ? {method: 'POST', body}
    : body ? {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)} : {};
  const response = await fetch(api + path, options);
  const data = await response.json();
  if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Check the input and try again.');
  return data;
}

export async function upload(path, audio, fields) {
  const form = new FormData();
  form.append('audio', web ? audio : {uri: audio, name: 'recording.m4a', type: 'audio/mp4'},
    ...(web ? ['recording.webm'] : []));
  Object.entries(fields).forEach(([key, value]) => form.append(key, value));
  try {
    return await request(path, form);
  } finally {
    if (!web && audio) await FileSystem.deleteAsync(audio, {idempotent: true}).catch(() => {});
  }
}
