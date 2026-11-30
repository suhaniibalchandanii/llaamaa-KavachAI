import React, {useEffect, useRef, useState} from 'react';
import {ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {api, beginRecording, languages, prompts, request, speak, upload, web} from './voice';

const palette = {background: '#f3f5ef', surface: '#ffffff', ink: '#142c23', muted: '#52665a',
  line: '#d9e3d8', green: '#18583f', light: '#e4f0e5', accent: '#ddf4bd', dark: '#143b2d'};
const examples = [
  {id: 'family', tag: 'LOW RISK DEMO', title: 'Genuine family call', detail: 'A familiar voice checking in.', icon: '☎'},
  {id: 'clone', tag: 'HIGH RISK DEMO', title: 'Cloned family voice', detail: 'An urgent request for ₹30,000.', icon: '◉'},
  {id: 'bank', tag: 'HIGH RISK DEMO', title: 'Fake bank official', detail: 'A caller demands an OTP.', icon: '▤'},
];

function Button({label, onPress, secondary = false, disabled = false}) {
  return <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled}
    style={({pressed}) => [styles.button, secondary && styles.secondary, (pressed || disabled) && {opacity: .62}]}>
    <Text style={[styles.buttonText, secondary && styles.secondaryText]}>{label}</Text>
  </Pressable>;
}

function Panel({title, children}) {
  return <View style={styles.panel}><Text accessibilityRole="header" style={styles.heading}>{title}</Text>{children}</View>;
}

export default function App() {
  const {width} = useWindowDimensions();
  const wide = width >= 760;
  const [screen, setScreen] = useState('Home');
  const [lang, setLang] = useState('en');
  const [contacts, setContacts] = useState([]);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [transcript, setTranscript] = useState('');
  const [result, setResult] = useState(null);
  const [health, setHealth] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState('');
  const [referencePhone, setReferencePhone] = useState('');
  const [live, setLive] = useState(null);
  const liveSession = useRef(null);
  const [consent, setConsent] = useState(false);
  const [selected, setSelected] = useState(null);
  const [recordContact, setRecordContact] = useState(null);
  const [postAction, setPostAction] = useState('');
  const [voiceReady, setVoiceReady] = useState(false);
  const stop = useRef(null);
  const timer = useRef(null);
  const locale = languages.find(item => item.id === lang).locale;
  const copy = prompts[lang];

  useEffect(() => {
    AsyncStorage.multiGet(['kavach-language', 'kavach-contacts']).then(rows => {
      const savedLang = rows[0][1];
      if (prompts[savedLang]) setLang(savedLang);
      if (rows[1][1]) setContacts(JSON.parse(rows[1][1]));
    }).catch(() => setNotice('Saved contacts could not be loaded.'));
    request('/api/health').then(setHealth).catch(() => {});
  }, []);

  function navigate(next) {
    setScreen(next);
    setError('');
    setNotice('');
  }

  function say(key) {
    speak(copy[key], locale);
  }

  function chooseLanguage(id) {
    setLang(id);
    AsyncStorage.setItem('kavach-language', id).catch(() => setError('Could not save language preference.'));
    const choice = languages.find(item => item.id === id);
    navigate('Contacts');
    speak(prompts[id].contact, choice.locale);
  }

  async function run(work) {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (failure) {
      setError(failure.message || 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function persist(next) {
    await AsyncStorage.setItem('kavach-contacts', JSON.stringify(next));
    setContacts(next);
  }

  function addContact() {
    run(async () => {
      const compact = phone.replace(/[ ()-]/g, '');
      if (!name.trim() || !/^\+?\d{7,15}$/.test(compact)) {
        throw new Error('Enter a name and a number with 7 to 15 digits.');
      }
      if (contacts.some(contact => contact.phone === compact)) throw new Error('This number is already saved.');
      await persist([...contacts, {name: name.trim(), phone: compact}]);
      setName('');
      setPhone('');
      setNotice('Trusted contact saved on this device.');
    });
  }

  function showResult(data) {
    setResult(data);
    setSelected(null);
    setPostAction('');
    navigate('Result');
    say(data.level);
  }

  function playScenario(id) {
    navigate('Call simulation');
    setResult(null);
    run(async () => {
      const data = await request('/api/scenarios/' + id);
      setResult(data);
      speak(data.transcript, 'hi-IN');
    });
  }

  function verification() {
    navigate('Verify');
    setSelected(contacts.length === 1 ? contacts[0] : null);
    say('verify');
  }

  function callback(contact) {
    if (!contact) return;
    navigate('Post-call');
    setSelected(contact);
    say('post');
  }

  function command(phrase) {
    const words = phrase.trim();
    if (!words) return setError(copy.repeat);
    if (screen === 'Setup' || screen === 'Home') {
      const choice = languages.find(item => item.aliases.test(words));
      if (choice) return chooseLanguage(choice.id);
    }
    if (screen === 'Verify' && /\b(?:no|nahi|cancel)\b|नहीं|வேண்டாம்|వద్దు/i.test(words)) {
      setSelected(null);
      return setNotice('Callback cancelled.');
    }
    if (screen === 'Verify' && /\b(?:yes|haan|han|call lagao|laga do)\b|हाँ|कॉल लगाओ|ஆம்|అవును/i.test(words)) {
      if (selected) return callback(selected);
      const matches = contacts.filter(item => words.toLowerCase().includes(item.name.toLowerCase()));
      if (matches.length === 1) return setSelected(matches[0]);
      return setError('Choose the trusted contact and confirm the saved number.');
    }
    if (/verify|really|identity|sach|beta|son|सच|बेटा|மகன்|కొడుకు/i.test(words)) return verification();
    setError(copy.repeat);
    say('repeat');
  }

  function listen() {
    const Recognition = web && (globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition);
    if (!Recognition) return toggleRecording('command');
    try {
      const listener = new Recognition();
      listener.lang = locale;
      listener.interimResults = false;
      listener.onresult = event => command(event.results[0][0].transcript);
      listener.onerror = () => setError(copy.repeat);
      listener.onend = () => setVoiceReady(false);
      listener.start();
      setVoiceReady(true);
    } catch (failure) {
      setError(failure.message);
    }
  }

  async function finishRecording(kind, contact) {
    clearTimeout(timer.current);
    liveSession.current = null;
    const finish = stop.current;
    if (!finish) return;
    stop.current = null;
    setRecording('');
    await run(async () => {
      const audio = await finish();
      if (kind === 'enroll') {
        const {profile_token} = await upload('/api/voice/register', audio, {consent: 'true'});
        await persist(contacts.map(item => item.phone === contact.phone ? {...item, profile_token} : item));
        setConsent(false);
        setRecordContact(null);
        setNotice('Temporary voice reference added.');
        return;
      }
      const data = await upload('/api/analyze/audio', audio, kind === 'command' ? {} : {
        transcript, profile_token: contacts.find(item => item.phone === referencePhone)?.profile_token || '',
      });
      if (kind === 'command') {
        if (!data.transcript) throw new Error(data.warnings?.[0] || copy.repeat);
        command(data.transcript);
      } else showResult(data);
    });
  }

  async function toggleRecording(kind, contact) {
    if (stop.current) return finishRecording(kind, contact);
    await run(async () => {
      setLive(null);
      const session = {pending: false};
      liveSession.current = session;
      const onWindow = kind === 'analysis' && (health?.detector_configured || health?.whisper_configured)
        ? async audio => {
            if (session.pending || liveSession.current !== session) return;
            session.pending = true;
            try {
              const data = await upload('/api/analyze/audio', audio, {
                profile_token: contacts.find(item => item.phone === referencePhone)?.profile_token || '',
              });
              if (liveSession.current === session) setLive(data.level);
            } catch {
              // The final upload can still succeed after a dropped live window.
            } finally {
              session.pending = false;
            }
          }
        : undefined;
      stop.current = await beginRecording(onWindow);
      setRecording(kind);
      timer.current = setTimeout(() => finishRecording(kind, contact), kind === 'command' ? 7000 : 30000);
    });
  }

  function recordButton(kind, contact) {
    return <Button label={recording === kind ? 'Stop recording' : kind === 'enroll' ? 'Record voice sample' : 'Record and analyse'}
      disabled={busy || Boolean(recording && recording !== kind)} onPress={() => toggleRecording(kind, contact)} />;
  }

  function voiceButton() {
    return <Button secondary label={recording === 'command' ? 'Stop recording' : voiceReady ? 'Listening…' : 'Use microphone'}
      disabled={busy || voiceReady || Boolean(recording && recording !== 'command')} onPress={listen} />;
  }

  const locked = busy || Boolean(recording) || voiceReady;
  return <ScrollView style={styles.root} contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
    <View style={[styles.top, !wide && styles.topSmall]}>
      <Pressable accessibilityRole="button" onPress={() => navigate('Home')} disabled={locked} style={styles.brand}>
        <Text style={styles.logo}>K</Text>
        <View><Text style={styles.wordmark}>Kavach AI</Text><Text style={styles.caption}>VOICE SAFETY ASSISTANT</Text></View>
      </Pressable>
      <View style={styles.nav}>
        {['Home', 'Analyse', 'Contacts'].map(item => <Pressable key={item} accessibilityRole="tab"
          accessibilityState={{selected: screen === item}} disabled={locked} onPress={() => navigate(item)}
          style={[styles.navItem, screen === item && {backgroundColor: palette.light}]}>
          <Text style={styles.navText}>{item}</Text>
        </Pressable>)}
      </View>
    </View>

    {screen === 'Home' && <>
      <View style={[styles.hero, wide && styles.heroWide]}>
        <View style={{flex: 1}}>
          <Text style={styles.heroLabel}>●  VOICE FRAUD PROTECTION</Text>
          <Text accessibilityRole="header" style={[styles.heroTitle, wide && {fontSize: 57}]}>Trust the person,{'\n'}not just the voice.</Text>
          <Text style={styles.heroCopy}>Spot suspicious requests and call someone you trust before sending money or sharing a code.</Text>
          <View style={styles.actionRow}>
            <Button label="Start a simulation" onPress={() => playScenario('clone')} disabled={busy} />
            <Button label="Set up voice" secondary onPress={() => {navigate('Setup'); say('start');}} disabled={busy} />
          </View>
        </View>
        {wide && <View style={styles.visual} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <View style={styles.visualRing}><View style={styles.visualInner}>
            {[22, 37, 58, 86, 60, 39, 22].map((height, index) =>
              <View key={index} style={{height, width: 6, borderRadius: 5, backgroundColor: palette.accent}} />)}
          </View></View>
        </View>}
      </View>
      <View style={styles.sectionTitle}><Text accessibilityRole="header" style={styles.heading}>Try a call</Text>
        <Text style={styles.meta}>SIMULATED CALLS</Text></View>
      <View style={[styles.cards, {flexDirection: wide ? 'row' : 'column'}]}>
        {examples.map(example => <Pressable key={example.id} onPress={() => playScenario(example.id)}
          disabled={busy} accessibilityRole="button" style={({pressed}) => [styles.card, pressed && {backgroundColor: palette.light}]}>
          <View style={styles.cardTop}><Text style={styles.icon}>{example.icon}</Text><Text style={styles.meta}>{example.tag}</Text></View>
          <Text style={styles.cardTitle}>{example.title}</Text>
          <Text style={styles.muted}>{example.detail}</Text>
          <Text style={styles.cardLink}>Play scenario →</Text>
        </Pressable>)}
      </View>
    </>}

    {screen === 'Setup' && <Panel title={copy.start}>
      <Text style={styles.muted}>Speak your language or choose one below. Browser voice commands may use your browser’s speech service.</Text>
      <View style={styles.actionRow}>{languages.map(item => <Button key={item.id} label={item.label}
        secondary={lang !== item.id} onPress={() => chooseLanguage(item.id)} disabled={locked} />)}</View>
      {voiceButton()}
    </Panel>}

    {screen === 'Contacts' && <Panel title="Trusted contacts">
      <Text style={styles.muted}>{copy.contact} Saved contacts are available offline after the app opens.</Text>
      {contacts.map(contact => <View key={contact.phone} style={styles.contact}>
        <View><Text style={styles.cardTitle}>{contact.name}</Text><Text style={styles.muted}>{contact.phone}</Text></View>
        <View style={styles.actionRow}>
          <Button secondary label={contact.profile_token ? 'Remove voice reference' : 'Add voice reference'}
            disabled={locked} onPress={() => {
              if (!contact.profile_token) {setRecordContact(contact); setConsent(false); return;}
              run(async () => {
                const response = await fetch(api + '/api/voice/' + contact.profile_token, {method: 'DELETE'});
                if (!response.ok) throw new Error('Could not remove the server reference. Try again.');
                await persist(contacts.map(item => item.phone === contact.phone ? {name: item.name, phone: item.phone} : item));
              });
            }} />
        </View>
      </View>)}
      {recordContact && <View style={styles.inset}>
        <Text style={styles.cardTitle}>Voice reference for {recordContact.name}</Text>
        <Text style={styles.muted}>Only record with this person's permission. The server keeps temporary voice features and discards the recording.</Text>
        <Button label={consent ? '✓ Permission confirmed' : 'Confirm permission'} secondary
          disabled={locked} onPress={() => setConsent(!consent)} />
        {consent && recordButton('enroll', recordContact)}
      </View>}
      <TextInput accessibilityLabel="Contact name" placeholder="Name or relationship" value={name}
        onChangeText={setName} maxLength={60} style={styles.input} />
      <TextInput accessibilityLabel="Contact phone number" placeholder="Saved phone number" value={phone}
        onChangeText={setPhone} keyboardType="phone-pad" maxLength={19} style={styles.input} />
      <Button label="Save trusted contact" onPress={addContact} disabled={locked} />
      <Button label="Change spoken language" secondary onPress={() => {navigate('Setup'); say('start');}} disabled={locked} />
    </Panel>}

    {screen === 'Analyse' && <Panel title="Analyse a call sample">
      <Text style={styles.muted}>Record up to 30 seconds of audio you have permission to share, or type what the caller said.</Text>
      <Text style={styles.muted}>{health?.detector_configured ? 'Acoustic model configured.' : 'Acoustic model weights unavailable. Transcript analysis is available.'}</Text>
      <TextInput accessibilityLabel="Caller transcript" placeholder="Type what the caller said" value={transcript}
        onChangeText={setTranscript} maxLength={10000} multiline style={[styles.input, {minHeight: 90}]} />
      {contacts.some(item => item.profile_token) && <View style={styles.actionRow}>
        <Text style={styles.muted}>Optional voice reference</Text>
        <Button secondary label="None" disabled={locked} onPress={() => setReferencePhone('')} />
        {contacts.filter(item => item.profile_token).map(item => <Button label={(referencePhone === item.phone ? '✓ ' : '') + item.name}
          key={item.phone} secondary disabled={locked} onPress={() => setReferencePhone(item.phone)} />)}
      </View>}
      {recording === 'analysis' && live && <Text accessibilityLiveRegion="polite" style={styles.meta}>LIVE DETECTED RISK · {live.toUpperCase()}</Text>}
      <View style={styles.actionRow}>{recordButton('analysis')}
        <Button label="Analyse transcript" secondary disabled={locked || !transcript.trim()}
          onPress={() => run(async () => showResult(await request('/api/analyze/text', {transcript})))} />
      </View>
    </Panel>}

    {screen === 'Call simulation' && <Panel title="Incoming simulated call">
      {result && <>
        <Text style={styles.cardTitle}>{result.title}</Text><Text style={styles.quote}>“{result.transcript}”</Text>
        <View style={styles.actionRow}>
          <Button label="Analyse this call" onPress={() => showResult(result)} disabled={busy} />
          <Button label="Replay caller" secondary onPress={() => speak(result.transcript, 'hi-IN')} />
        </View>
      </>}
    </Panel>}

    {screen === 'Result' && result && <Panel title="Call analysis">
      <View style={[styles.risk, result.level === 'high' ? styles.riskHigh : result.level === 'uncertain' ? styles.riskUncertain : styles.riskLow]}>
        <Text accessibilityRole="header" style={styles.riskTitle}>{({high: 'High detected risk', uncertain: 'Uncertain risk', low: 'Low detected risk'})[result.level]}</Text>
        <Text style={styles.riskText}>{copy[result.level]}</Text>
      </View>
      <Text style={styles.meta}>{result.mode === 'simulation' ? 'SIMULATION · SYNTHETIC-SPEECH SCORE IS ILLUSTRATIVE' :
        result.calibrated ? 'CALIBRATED CALL SCORE' : 'UNCALIBRATED RISK INDICATOR'}</Text>
      {Boolean(result.transcript) && <Text style={styles.quote}>“{result.transcript}”</Text>}
      {result.signals.length > 0 && <Text style={styles.muted}>Detected signals: {result.signals.join(', ')}</Text>}
      {result.windows?.length > 0 && <Text style={styles.muted}>Analysed {result.windows.length} acoustic windows.</Text>}
      {result.warnings?.map(warning => <Text key={warning} style={styles.muted}>{warning}</Text>)}
      <View style={styles.actionRow}>
        <Button label="Verify with a saved number" onPress={verification} disabled={locked} />
        <Button label="Hear guidance" secondary onPress={() => say(result.level)} disabled={locked} />
        {voiceButton()}
      </View>
    </Panel>}

    {screen === 'Verify' && <Panel title="Verify the caller">
      <Text style={styles.quote}>{copy.verify}</Text>
      {contacts.length === 0 && <>
        <Text style={styles.muted}>Add a trusted contact first so Kavach can use the number you already know.</Text>
        <Button label="Add a trusted contact" onPress={() => navigate('Contacts')} />
        {result?.mode === 'simulation' && <Button label="Use demo contact" secondary
          onPress={() => setSelected({name: 'My son (demo)', phone: '+91 00000 00000'})} />}
      </>}
      <View style={styles.actionRow}>{contacts.map(contact => <Button key={contact.phone}
        secondary={selected?.phone !== contact.phone} label={contact.name} disabled={locked}
        onPress={() => setSelected(contact)} />)}</View>
      {selected && <View style={styles.inset}>
        <Text style={styles.cardTitle}>{selected.name}</Text><Text style={styles.muted}>{selected.phone}</Text>
        <Button label="Confirm simulated callback" onPress={() => callback(selected)} disabled={locked} />
      </View>}
      {voiceButton()}
    </Panel>}

    {screen === 'Post-call' && <Panel title="Simulated callback complete">
      <Text style={styles.muted}>Called {selected?.name} at {selected?.phone} in the demo.</Text>
      <Text style={styles.quote}>{copy.post}</Text>
      <View style={styles.actionRow}>
        <Button label="Block number" onPress={() => setPostAction('block')} />
        <Button label="Report number" secondary onPress={() => setPostAction('report')} />
        <Button label="Done" secondary onPress={() => navigate('Home')} />
      </View>
      {postAction && <View style={styles.inset}>
        <Text style={styles.cardTitle}>Confirm simulated {postAction}</Text>
        <View style={styles.actionRow}>
          <Button label="Confirm" onPress={() => {setNotice(postAction === 'block' ? 'Demo block confirmed.' : 'Demo report confirmed.'); setPostAction('');}} />
          <Button label="Cancel" secondary onPress={() => setPostAction('')} />
        </View>
      </View>}
    </Panel>}

    {busy && <ActivityIndicator accessibilityLabel="Loading" color={palette.green} style={{margin: 14}} />}
    {Boolean(error) && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    {Boolean(notice) && <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text>}
    <View style={styles.footer}><Text style={styles.muted}>Kavach AI</Text><Text style={styles.muted}>Cellular calls, blocks and reports are simulated.</Text></View>
  </ScrollView>;
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: palette.background},
  page: {alignSelf: 'center', width: '100%', maxWidth: 1170, paddingHorizontal: 24, paddingBottom: 24},
  top: {paddingVertical: 22, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14},
  topSmall: {flexWrap: 'wrap'},
  brand: {flexDirection: 'row', alignItems: 'center', gap: 11},
  logo: {color: palette.accent, backgroundColor: palette.dark, borderRadius: 12, overflow: 'hidden', width: 45,
    height: 45, lineHeight: 45, fontSize: 25, fontWeight: '800', textAlign: 'center'},
  wordmark: {color: palette.ink, fontSize: 21, fontWeight: '800'},
  caption: {color: palette.muted, fontSize: 9, fontWeight: '700', letterSpacing: 1.5},
  nav: {flexDirection: 'row', gap: 4},
  navItem: {paddingHorizontal: 14, paddingVertical: 12, borderRadius: 20},
  navText: {color: palette.ink, fontSize: 14, fontWeight: '600'},
  hero: {backgroundColor: palette.dark, borderRadius: 25, padding: 26, gap: 20},
  heroWide: {flexDirection: 'row', alignItems: 'center', padding: 44},
  heroLabel: {color: palette.accent, fontSize: 11, fontWeight: '700', letterSpacing: 1.8, marginBottom: 16},
  heroTitle: {color: '#f7fbf4', fontSize: 38, fontWeight: '800', letterSpacing: -1.8},
  heroCopy: {color: '#d3e3d7', fontSize: 16, lineHeight: 24, maxWidth: 490, marginTop: 14, marginBottom: 22},
  visual: {width: '33%', alignItems: 'center'},
  visualRing: {width: 212, height: 212, borderWidth: 1, borderColor: '#66856c', borderRadius: 106,
    alignItems: 'center', justifyContent: 'center', backgroundColor: '#234c39'},
  visualInner: {width: 164, height: 164, borderRadius: 82, borderWidth: 1, borderColor: '#8aa879',
    flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'center'},
  actionRow: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 9},
  button: {backgroundColor: palette.accent, borderRadius: 11, paddingHorizontal: 16, minHeight: 47,
    alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start', borderWidth: 1, borderColor: '#c5dcaa'},
  buttonText: {fontSize: 15, fontWeight: '700', color: palette.ink},
  secondary: {backgroundColor: palette.surface, borderColor: palette.line},
  secondaryText: {color: palette.green},
  sectionTitle: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 26, marginBottom: 12},
  heading: {fontSize: 27, fontWeight: '800', color: palette.ink, letterSpacing: -.6},
  cards: {gap: 12},
  card: {flex: 1, padding: 20, borderRadius: 18, borderWidth: 1, borderColor: palette.line, backgroundColor: palette.surface, gap: 7},
  cardTop: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 7},
  icon: {height: 36, width: 36, lineHeight: 36, textAlign: 'center', borderRadius: 10, overflow: 'hidden',
    backgroundColor: palette.light, color: palette.green, fontSize: 19},
  cardTitle: {fontSize: 19, fontWeight: '700', color: palette.ink},
  cardLink: {fontSize: 14, fontWeight: '700', color: palette.green, marginTop: 8},
  meta: {color: palette.muted, fontSize: 10, fontWeight: '800', letterSpacing: .9},
  muted: {color: palette.muted, fontSize: 14, lineHeight: 21},
  panel: {padding: 23, borderRadius: 20, borderWidth: 1, borderColor: palette.line, backgroundColor: palette.surface, gap: 13},
  input: {minHeight: 46, borderWidth: 1, borderColor: palette.line, borderRadius: 10, padding: 11, color: palette.ink, fontSize: 16},
  contact: {padding: 12, borderWidth: 1, borderColor: palette.line, borderRadius: 12, gap: 10},
  quote: {color: palette.ink, fontSize: 18, lineHeight: 26},
  inset: {padding: 14, borderRadius: 12, backgroundColor: palette.light, gap: 9},
  risk: {padding: 15, borderRadius: 12, gap: 5},
  riskHigh: {backgroundColor: '#f9d8d8', borderWidth: 1, borderColor: '#bd4545'},
  riskUncertain: {backgroundColor: '#ffefc8', borderWidth: 1, borderColor: '#af7931'},
  riskLow: {backgroundColor: palette.light, borderWidth: 1, borderColor: '#8bbb94'},
  riskTitle: {fontSize: 22, fontWeight: '800', color: '#2c201b'},
  riskText: {fontSize: 16, color: '#322821'},
  error: {color: '#882028', padding: 12, fontSize: 15},
  notice: {color: palette.green, padding: 12, fontSize: 15},
  footer: {marginTop: 25, borderTopWidth: 1, borderColor: palette.line, paddingTop: 14,
    flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 5},
});
