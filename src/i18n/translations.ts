/**
 * All UI translations live in one file for easier maintenance.
 * v1 ships a focused set of high-traffic keys — long-tail UI falls back
 * to English via the i18next fallback chain.
 *
 * Languages: en, hi, ta, te, mr, bn, gu, kn, ml, pa, de, es, pt
 */

export type LangCode =
  | 'en' | 'hi' | 'ta' | 'te' | 'mr' | 'bn'
  | 'gu' | 'kn' | 'ml' | 'pa' | 'de' | 'es' | 'pt';

export const SUPPORTED_LANGUAGES: ReadonlyArray<{
  code: LangCode;
  native: string;
  english: string;
  flag: string;
}> = [
  { code: 'en', native: 'English',    english: 'English',    flag: '🇬🇧' },
  { code: 'hi', native: 'हिन्दी',      english: 'Hindi',      flag: '🇮🇳' },
  { code: 'ta', native: 'தமிழ்',       english: 'Tamil',      flag: '🇮🇳' },
  { code: 'te', native: 'తెలుగు',      english: 'Telugu',     flag: '🇮🇳' },
  { code: 'mr', native: 'मराठी',       english: 'Marathi',    flag: '🇮🇳' },
  { code: 'bn', native: 'বাংলা',       english: 'Bengali',    flag: '🇮🇳' },
  { code: 'gu', native: 'ગુજરાતી',     english: 'Gujarati',   flag: '🇮🇳' },
  { code: 'kn', native: 'ಕನ್ನಡ',       english: 'Kannada',    flag: '🇮🇳' },
  { code: 'ml', native: 'മലയാളം',     english: 'Malayalam',  flag: '🇮🇳' },
  { code: 'pa', native: 'ਪੰਜਾਬੀ',      english: 'Punjabi',    flag: '🇮🇳' },
  { code: 'de', native: 'Deutsch',    english: 'German',     flag: '🇩🇪' },
  { code: 'es', native: 'Español',    english: 'Spanish',    flag: '🇪🇸' },
  { code: 'pt', native: 'Português',  english: 'Portuguese', flag: '🇵🇹' },
];

/**
 * Returns the full English name for an AI prompt instruction.
 */
export function langName(code: string): string {
  return SUPPORTED_LANGUAGES.find(l => l.code === code)?.english || 'English';
}

type Dict = Record<string, string>;

const en: Dict = {
  'common.continue': 'Continue',
  'common.back': 'Back',
  'common.skip': 'Skip',
  'common.save': 'Save',
  'common.cancel': 'Cancel',
  'common.next': 'Next',
  'common.done': 'Done',
  'common.loading': 'Loading…',
  'common.retry': 'Retry',
  'common.search': 'Search',

  'language.title': 'Choose your language',
  'language.subtitle': 'You can change this anytime in Settings. AI insights will respond in your chosen language.',
  'language.eyebrow': 'Step 1',
  'language.section_settings': 'Language',
  'language.section_settings_desc': 'App interface and AI insights',

  'nav.dashboard': 'Home',
  'nav.charts': 'Charts',
  'nav.tools': 'Tools',
  'tools.custom-backtest': 'Custom Backtest',
  'tools.preset-backtest': 'Preset Backtest',
  'tools.journal': 'Trade Journal',
  'tools.margin': 'Custom Margin',
  'tools.breadth': 'Advance/Decline',
  'tools.market.stocks': 'Stocks',
  'tools.market.fno': 'F&O',
  'tools.market.crypto': 'Crypto',
  'nav.watchlist': 'Watchlist',
  'nav.portfolio': 'Portfolio',
  'nav.profile': 'Profile',

  'auth.signin': 'Sign In',
  'auth.continue_as_guest': 'Continue as Guest',
  'auth.signup': 'Sign Up',
  'auth.required_title': 'Sign in required',

  'share.open_in_app': 'Open in App',
  'share.get_app': 'Get the App on Google Play',
  'share.continue_web': 'Continue on Web',
  'share.invalid': 'Invalid share link.',
  'share.opening': 'Trying to open this in the Algo Insight app…',
  'share.view_on_stock': 'View this stock on Algo Insight.',
  'share.view_on_crypto': 'View this crypto pair on Algo Insight.',
  'share.tagline': 'AI-powered paper trading & market insights',
  'share.ios_soon': 'iOS app coming soon. Paper trading only — Algo Insight does not provide investment advice.',

  'settings.title': 'Settings',
};

const hi: Dict = {
  'common.continue': 'जारी रखें',
  'common.back': 'वापस',
  'common.skip': 'छोड़ें',
  'common.save': 'सहेजें',
  'common.cancel': 'रद्द करें',
  'common.next': 'अगला',
  'common.done': 'पूर्ण',
  'common.loading': 'लोड हो रहा है…',
  'common.retry': 'पुनः प्रयास',
  'common.search': 'खोजें',

  'language.title': 'अपनी भाषा चुनें',
  'language.subtitle': 'आप इसे कभी भी सेटिंग्स में बदल सकते हैं। AI विश्लेषण आपकी चुनी हुई भाषा में होंगे।',
  'language.eyebrow': 'चरण 1',
  'language.section_settings': 'भाषा',
  'language.section_settings_desc': 'ऐप और AI विश्लेषण की भाषा',

  'nav.dashboard': 'होम',
  'nav.charts': 'चार्ट',
  'nav.watchlist': 'वॉचलिस्ट',
  'nav.portfolio': 'पोर्टफोलियो',
  'nav.profile': 'प्रोफ़ाइल',

  'auth.signin': 'साइन इन',
  'auth.continue_as_guest': 'अतिथि के रूप में जारी रखें',
  'auth.signup': 'खाता बनाएँ',
  'auth.required_title': 'साइन इन आवश्यक',

  'share.open_in_app': 'ऐप में खोलें',
  'share.get_app': 'Google Play से ऐप डाउनलोड करें',
  'share.continue_web': 'वेब पर जारी रखें',
  'share.invalid': 'अमान्य शेयर लिंक।',
  'share.opening': 'इसे Algo Insight ऐप में खोलने का प्रयास कर रहे हैं…',
  'share.view_on_stock': 'इस स्टॉक को Algo Insight पर देखें।',
  'share.view_on_crypto': 'इस क्रिप्टो पेयर को Algo Insight पर देखें।',
  'share.tagline': 'AI-संचालित पेपर ट्रेडिंग और बाज़ार विश्लेषण',
  'share.ios_soon': 'iOS ऐप जल्द आ रहा है। केवल पेपर ट्रेडिंग — Algo Insight निवेश सलाह नहीं देता।',

  'settings.title': 'सेटिंग्स',
};

const ta: Dict = {
  'common.continue': 'தொடரவும்',
  'common.back': 'பின்னால்',
  'common.skip': 'தவிர்',
  'common.save': 'சேமி',
  'common.cancel': 'ரத்து',
  'common.next': 'அடுத்து',
  'common.done': 'முடிந்தது',
  'common.loading': 'ஏற்றுகிறது…',
  'common.retry': 'மீண்டும் முயற்சி',
  'common.search': 'தேடு',

  'language.title': 'உங்கள் மொழியைத் தேர்வுசெய்க',
  'language.subtitle': 'அமைப்புகளில் எப்போது வேண்டுமானாலும் மாற்றலாம். AI பகுப்பாய்வுகள் உங்கள் மொழியில் இருக்கும்.',
  'language.eyebrow': 'படி 1',
  'language.section_settings': 'மொழி',
  'language.section_settings_desc': 'பயன்பாடு மற்றும் AI பகுப்பாய்வு மொழி',

  'nav.dashboard': 'முகப்பு',
  'nav.charts': 'வரைபடம்',
  'nav.watchlist': 'கண்காணிப்பு',
  'nav.portfolio': 'போர்ட்ஃபோலியோ',
  'nav.profile': 'சுயவிவரம்',

  'auth.signin': 'உள்நுழைய',
  'auth.continue_as_guest': 'விருந்தினராக தொடரவும்',
  'auth.signup': 'பதிவுசெய்',
  'auth.required_title': 'உள்நுழைவு தேவை',

  'share.open_in_app': 'பயன்பாட்டில் திற',
  'share.get_app': 'Google Play-இல் பெறுக',
  'share.continue_web': 'வலையில் தொடரவும்',
  'share.invalid': 'தவறான பகிர்வு இணைப்பு.',
  'share.opening': 'Algo Insight பயன்பாட்டில் திறக்க முயற்சிக்கிறது…',
  'share.view_on_stock': 'இந்த பங்கை Algo Insight-இல் பார்க்கவும்.',
  'share.view_on_crypto': 'இந்த கிரிப்டோ ஜோடியை Algo Insight-இல் பார்க்கவும்.',
  'share.tagline': 'AI-இயங்கும் பேப்பர் வர்த்தகம் மற்றும் சந்தை நுண்ணறிவு',
  'share.ios_soon': 'iOS பயன்பாடு விரைவில். பேப்பர் வர்த்தகம் மட்டுமே — Algo Insight முதலீட்டு ஆலோசனை வழங்காது.',

  'settings.title': 'அமைப்புகள்',
};

const te: Dict = {
  'common.continue': 'కొనసాగించండి',
  'common.back': 'వెనుకకు',
  'common.skip': 'దాటవేయి',
  'common.save': 'సేవ్',
  'common.cancel': 'రద్దు',
  'common.next': 'తదుపరి',
  'common.done': 'పూర్తయింది',
  'common.loading': 'లోడ్ అవుతోంది…',
  'common.retry': 'మళ్లీ ప్రయత్నించండి',
  'common.search': 'వెతుకు',

  'language.title': 'మీ భాషను ఎంచుకోండి',
  'language.subtitle': 'మీరు దీన్ని సెట్టింగ్‌లలో ఎప్పుడైనా మార్చవచ్చు. AI విశ్లేషణలు మీ భాషలో ఉంటాయి.',
  'language.eyebrow': 'దశ 1',
  'language.section_settings': 'భాష',
  'language.section_settings_desc': 'యాప్ మరియు AI భాష',

  'nav.dashboard': 'హోమ్',
  'nav.charts': 'చార్ట్‌లు',
  'nav.watchlist': 'వాచ్‌లిస్ట్',
  'nav.portfolio': 'పోర్ట్‌ఫోలియో',
  'nav.profile': 'ప్రొఫైల్',

  'auth.signin': 'సైన్ ఇన్',
  'auth.continue_as_guest': 'అతిథిగా కొనసాగండి',
  'auth.signup': 'సైన్ అప్',
  'auth.required_title': 'సైన్ ఇన్ అవసరం',

  'share.open_in_app': 'యాప్‌లో తెరువు',
  'share.get_app': 'Google Play నుండి యాప్‌ను పొందండి',
  'share.continue_web': 'వెబ్‌లో కొనసాగించు',
  'share.invalid': 'చెల్లని షేర్ లింక్.',
  'share.opening': 'Algo Insight యాప్‌లో తెరవడానికి ప్రయత్నిస్తోంది…',
  'share.view_on_stock': 'ఈ స్టాక్‌ను Algo Insightలో చూడండి.',
  'share.view_on_crypto': 'ఈ క్రిప్టో జంటను Algo Insightలో చూడండి.',
  'share.tagline': 'AI ఆధారిత పేపర్ ట్రేడింగ్ & మార్కెట్ అంతర్దృష్టులు',
  'share.ios_soon': 'iOS యాప్ త్వరలో. పేపర్ ట్రేడింగ్ మాత్రమే — Algo Insight పెట్టుబడి సలహా ఇవ్వదు.',

  'settings.title': 'సెట్టింగ్‌లు',
};

const mr: Dict = {
  'common.continue': 'सुरू ठेवा',
  'common.back': 'मागे',
  'common.skip': 'वगळा',
  'common.save': 'जतन करा',
  'common.cancel': 'रद्द करा',
  'common.next': 'पुढे',
  'common.done': 'पूर्ण',
  'common.loading': 'लोड होत आहे…',
  'common.retry': 'पुन्हा प्रयत्न',
  'common.search': 'शोधा',

  'language.title': 'तुमची भाषा निवडा',
  'language.subtitle': 'तुम्ही हे कधीही सेटिंग्जमध्ये बदलू शकता. AI विश्लेषण तुमच्या भाषेत असेल.',
  'language.eyebrow': 'पायरी 1',
  'language.section_settings': 'भाषा',
  'language.section_settings_desc': 'ॲप आणि AI ची भाषा',

  'nav.dashboard': 'मुख्यपृष्ठ',
  'nav.charts': 'चार्ट्स',
  'nav.watchlist': 'वॉचलिस्ट',
  'nav.portfolio': 'पोर्टफोलिओ',
  'nav.profile': 'प्रोफाइल',

  'auth.signin': 'साइन इन',
  'auth.continue_as_guest': 'पाहुणे म्हणून सुरू ठेवा',
  'auth.signup': 'खाते तयार करा',
  'auth.required_title': 'साइन इन आवश्यक',

  'share.open_in_app': 'ॲपमध्ये उघडा',
  'share.get_app': 'Google Play वरून ॲप डाउनलोड करा',
  'share.continue_web': 'वेबवर सुरू ठेवा',
  'share.invalid': 'अवैध शेअर लिंक.',
  'share.opening': 'Algo Insight ॲपमध्ये उघडण्याचा प्रयत्न करत आहे…',
  'share.view_on_stock': 'हा स्टॉक Algo Insight वर पहा.',
  'share.view_on_crypto': 'ही क्रिप्टो जोडी Algo Insight वर पहा.',
  'share.tagline': 'AI-संचालित पेपर ट्रेडिंग आणि बाजार अंतर्दृष्टी',
  'share.ios_soon': 'iOS ॲप लवकरच. फक्त पेपर ट्रेडिंग — Algo Insight गुंतवणूक सल्ला देत नाही.',

  'settings.title': 'सेटिंग्ज',
};

const bn: Dict = {
  'common.continue': 'এগিয়ে যান',
  'common.back': 'পিছনে',
  'common.skip': 'এড়িয়ে যান',
  'common.save': 'সংরক্ষণ',
  'common.cancel': 'বাতিল',
  'common.next': 'পরবর্তী',
  'common.done': 'সম্পন্ন',
  'common.loading': 'লোড হচ্ছে…',
  'common.retry': 'পুনরায় চেষ্টা',
  'common.search': 'অনুসন্ধান',

  'language.title': 'আপনার ভাষা নির্বাচন করুন',
  'language.subtitle': 'আপনি এটি যেকোনো সময় সেটিংসে পরিবর্তন করতে পারেন। AI বিশ্লেষণ আপনার ভাষায় হবে।',
  'language.eyebrow': 'ধাপ ১',
  'language.section_settings': 'ভাষা',
  'language.section_settings_desc': 'অ্যাপ এবং AI ভাষা',

  'nav.dashboard': 'হোম',
  'nav.charts': 'চার্ট',
  'nav.watchlist': 'ওয়াচলিস্ট',
  'nav.portfolio': 'পোর্টফোলিও',
  'nav.profile': 'প্রোফাইল',

  'auth.signin': 'সাইন ইন',
  'auth.continue_as_guest': 'অতিথি হিসেবে চালিয়ে যান',
  'auth.signup': 'সাইন আপ',
  'auth.required_title': 'সাইন ইন প্রয়োজন',

  'share.open_in_app': 'অ্যাপে খুলুন',
  'share.get_app': 'Google Play থেকে অ্যাপ ডাউনলোড করুন',
  'share.continue_web': 'ওয়েবে চালিয়ে যান',
  'share.invalid': 'অবৈধ শেয়ার লিঙ্ক।',
  'share.opening': 'Algo Insight অ্যাপে খুলতে চেষ্টা করছে…',
  'share.view_on_stock': 'এই স্টকটি Algo Insight-এ দেখুন।',
  'share.view_on_crypto': 'এই ক্রিপ্টো জোড়াটি Algo Insight-এ দেখুন।',
  'share.tagline': 'AI-চালিত পেপার ট্রেডিং এবং বাজার বিশ্লেষণ',
  'share.ios_soon': 'iOS অ্যাপ শীঘ্রই আসছে। শুধুমাত্র পেপার ট্রেডিং — Algo Insight বিনিয়োগ পরামর্শ দেয় না।',

  'settings.title': 'সেটিংস',
};

const gu: Dict = {
  'common.continue': 'ચાલુ રાખો',
  'common.back': 'પાછળ',
  'common.skip': 'છોડો',
  'common.save': 'સાચવો',
  'common.cancel': 'રદ કરો',
  'common.next': 'આગળ',
  'common.done': 'પૂર્ણ',
  'common.loading': 'લોડ થઈ રહ્યું છે…',
  'common.retry': 'ફરી પ્રયાસ કરો',
  'common.search': 'શોધો',

  'language.title': 'તમારી ભાષા પસંદ કરો',
  'language.subtitle': 'તમે આ સેટિંગ્સમાં ગમે ત્યારે બદલી શકો છો. AI વિશ્લેષણ તમારી ભાષામાં હશે.',
  'language.eyebrow': 'પગલું 1',
  'language.section_settings': 'ભાષા',
  'language.section_settings_desc': 'ઍપ અને AI ભાષા',

  'nav.dashboard': 'હોમ',
  'nav.charts': 'ચાર્ટ',
  'nav.watchlist': 'વોચલિસ્ટ',
  'nav.portfolio': 'પોર્ટફોલિયો',
  'nav.profile': 'પ્રોફાઇલ',

  'auth.signin': 'સાઇન ઇન',
  'auth.continue_as_guest': 'મહેમાન તરીકે ચાલુ રાખો',
  'auth.signup': 'સાઇન અપ',
  'auth.required_title': 'સાઇન ઇન જરૂરી',

  'share.open_in_app': 'ઍપમાં ખોલો',
  'share.get_app': 'Google Play પરથી ઍપ મેળવો',
  'share.continue_web': 'વેબ પર ચાલુ રાખો',
  'share.invalid': 'અમાન્ય શેર લિંક.',
  'share.opening': 'Algo Insight ઍપમાં ખોલવાનો પ્રયાસ કરી રહ્યું છે…',
  'share.view_on_stock': 'આ સ્ટોકને Algo Insight પર જુઓ.',
  'share.view_on_crypto': 'આ ક્રિપ્ટો જોડીને Algo Insight પર જુઓ.',
  'share.tagline': 'AI-સંચાલિત પેપર ટ્રેડિંગ અને માર્કેટ આંતરદૃષ્ટિ',
  'share.ios_soon': 'iOS ઍપ ટૂંક સમયમાં. ફક્ત પેપર ટ્રેડિંગ — Algo Insight રોકાણ સલાહ આપતું નથી.',

  'settings.title': 'સેટિંગ્સ',
};

const kn: Dict = {
  'common.continue': 'ಮುಂದುವರಿಸಿ',
  'common.back': 'ಹಿಂದೆ',
  'common.skip': 'ಬಿಟ್ಟುಬಿಡಿ',
  'common.save': 'ಉಳಿಸಿ',
  'common.cancel': 'ರದ್ದುಮಾಡಿ',
  'common.next': 'ಮುಂದೆ',
  'common.done': 'ಮುಗಿಯಿತು',
  'common.loading': 'ಲೋಡ್ ಆಗುತ್ತಿದೆ…',
  'common.retry': 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ',
  'common.search': 'ಹುಡುಕಿ',

  'language.title': 'ನಿಮ್ಮ ಭಾಷೆಯನ್ನು ಆಯ್ಕೆಮಾಡಿ',
  'language.subtitle': 'ನೀವು ಇದನ್ನು ಯಾವಾಗ ಬೇಕಾದರೂ ಸೆಟ್ಟಿಂಗ್‌ಗಳಲ್ಲಿ ಬದಲಾಯಿಸಬಹುದು. AI ವಿಶ್ಲೇಷಣೆಗಳು ನಿಮ್ಮ ಭಾಷೆಯಲ್ಲಿರುತ್ತವೆ.',
  'language.eyebrow': 'ಹಂತ 1',
  'language.section_settings': 'ಭಾಷೆ',
  'language.section_settings_desc': 'ಆ್ಯಪ್ ಮತ್ತು AI ಭಾಷೆ',

  'nav.dashboard': 'ಮುಖಪುಟ',
  'nav.charts': 'ಚಾರ್ಟ್‌ಗಳು',
  'nav.watchlist': 'ವಾಚ್‌ಲಿಸ್ಟ್',
  'nav.portfolio': 'ಪೋರ್ಟ್‌ಫೋಲಿಯೋ',
  'nav.profile': 'ಪ್ರೊಫೈಲ್',

  'auth.signin': 'ಸೈನ್ ಇನ್',
  'auth.continue_as_guest': 'ಅತಿಥಿಯಾಗಿ ಮುಂದುವರಿಸಿ',
  'auth.signup': 'ಸೈನ್ ಅಪ್',
  'auth.required_title': 'ಸೈನ್ ಇನ್ ಅಗತ್ಯವಿದೆ',

  'share.open_in_app': 'ಆ್ಯಪ್‌ನಲ್ಲಿ ತೆರೆಯಿರಿ',
  'share.get_app': 'Google Play ನಿಂದ ಆ್ಯಪ್ ಪಡೆಯಿರಿ',
  'share.continue_web': 'ವೆಬ್‌ನಲ್ಲಿ ಮುಂದುವರಿಸಿ',
  'share.invalid': 'ಅಮಾನ್ಯ ಶೇರ್ ಲಿಂಕ್.',
  'share.opening': 'Algo Insight ಆ್ಯಪ್‌ನಲ್ಲಿ ತೆರೆಯಲು ಪ್ರಯತ್ನಿಸುತ್ತಿದೆ…',
  'share.view_on_stock': 'ಈ ಸ್ಟಾಕ್ ಅನ್ನು Algo Insight ನಲ್ಲಿ ನೋಡಿ.',
  'share.view_on_crypto': 'ಈ ಕ್ರಿಪ್ಟೋ ಜೋಡಿಯನ್ನು Algo Insight ನಲ್ಲಿ ನೋಡಿ.',
  'share.tagline': 'AI-ಚಾಲಿತ ಪೇಪರ್ ಟ್ರೇಡಿಂಗ್ ಮತ್ತು ಮಾರುಕಟ್ಟೆ ಒಳನೋಟಗಳು',
  'share.ios_soon': 'iOS ಆ್ಯಪ್ ಶೀಘ್ರದಲ್ಲೇ. ಕೇವಲ ಪೇಪರ್ ಟ್ರೇಡಿಂಗ್ — Algo Insight ಹೂಡಿಕೆ ಸಲಹೆ ನೀಡುವುದಿಲ್ಲ.',

  'settings.title': 'ಸೆಟ್ಟಿಂಗ್‌ಗಳು',
};

const ml: Dict = {
  'common.continue': 'തുടരുക',
  'common.back': 'പിന്നോട്ട്',
  'common.skip': 'ഒഴിവാക്കുക',
  'common.save': 'സംരക്ഷിക്കുക',
  'common.cancel': 'റദ്ദാക്കുക',
  'common.next': 'അടുത്തത്',
  'common.done': 'പൂർത്തിയായി',
  'common.loading': 'ലോഡ് ചെയ്യുന്നു…',
  'common.retry': 'വീണ്ടും ശ്രമിക്കുക',
  'common.search': 'തിരയുക',

  'language.title': 'നിങ്ങളുടെ ഭാഷ തിരഞ്ഞെടുക്കുക',
  'language.subtitle': 'ഇത് നിങ്ങൾക്ക് എപ്പോൾ വേണമെങ്കിലും സെറ്റിംഗ്‌സിൽ മാറ്റാം. AI വിശകലനങ്ങൾ നിങ്ങളുടെ ഭാഷയിലായിരിക്കും.',
  'language.eyebrow': 'ഘട്ടം 1',
  'language.section_settings': 'ഭാഷ',
  'language.section_settings_desc': 'ആപ്പും AI ഭാഷയും',

  'nav.dashboard': 'ഹോം',
  'nav.charts': 'ചാർട്ടുകൾ',
  'nav.watchlist': 'വാച്ച്‌ലിസ്റ്റ്',
  'nav.portfolio': 'പോർട്ട്‌ഫോളിയോ',
  'nav.profile': 'പ്രൊഫൈൽ',

  'auth.signin': 'സൈൻ ഇൻ',
  'auth.continue_as_guest': 'അതിഥിയായി തുടരുക',
  'auth.signup': 'സൈൻ അപ്പ്',
  'auth.required_title': 'സൈൻ ഇൻ ആവശ്യമാണ്',

  'share.open_in_app': 'ആപ്പിൽ തുറക്കുക',
  'share.get_app': 'Google Play-ൽ നിന്ന് ആപ്പ് നേടുക',
  'share.continue_web': 'വെബിൽ തുടരുക',
  'share.invalid': 'അസാധുവായ ഷെയർ ലിങ്ക്.',
  'share.opening': 'Algo Insight ആപ്പിൽ തുറക്കാൻ ശ്രമിക്കുന്നു…',
  'share.view_on_stock': 'ഈ സ്റ്റോക്ക് Algo Insight-ൽ കാണുക.',
  'share.view_on_crypto': 'ഈ ക്രിപ്റ്റോ ജോഡി Algo Insight-ൽ കാണുക.',
  'share.tagline': 'AI-പവർഡ് പേപ്പർ ട്രേഡിംഗും മാർക്കറ്റ് ഉൾക്കാഴ്ചകളും',
  'share.ios_soon': 'iOS ആപ്പ് ഉടൻ വരുന്നു. പേപ്പർ ട്രേഡിംഗ് മാത്രം — Algo Insight നിക്ഷേപ ഉപദേശം നൽകുന്നില്ല.',

  'settings.title': 'സെറ്റിംഗ്‌സ്',
};

const pa: Dict = {
  'common.continue': 'ਜਾਰੀ ਰੱਖੋ',
  'common.back': 'ਵਾਪਸ',
  'common.skip': 'ਛੱਡੋ',
  'common.save': 'ਸੰਭਾਲੋ',
  'common.cancel': 'ਰੱਦ ਕਰੋ',
  'common.next': 'ਅਗਲਾ',
  'common.done': 'ਮੁਕੰਮਲ',
  'common.loading': 'ਲੋਡ ਹੋ ਰਿਹਾ ਹੈ…',
  'common.retry': 'ਮੁੜ ਕੋਸ਼ਿਸ਼ ਕਰੋ',
  'common.search': 'ਖੋਜੋ',

  'language.title': 'ਆਪਣੀ ਭਾਸ਼ਾ ਚੁਣੋ',
  'language.subtitle': 'ਤੁਸੀਂ ਇਸਨੂੰ ਸੈਟਿੰਗਾਂ ਵਿੱਚ ਕਦੇ ਵੀ ਬਦਲ ਸਕਦੇ ਹੋ। AI ਵਿਸ਼ਲੇਸ਼ਣ ਤੁਹਾਡੀ ਭਾਸ਼ਾ ਵਿੱਚ ਹੋਵੇਗਾ।',
  'language.eyebrow': 'ਕਦਮ 1',
  'language.section_settings': 'ਭਾਸ਼ਾ',
  'language.section_settings_desc': 'ਐਪ ਅਤੇ AI ਭਾਸ਼ਾ',

  'nav.dashboard': 'ਹੋਮ',
  'nav.charts': 'ਚਾਰਟ',
  'nav.watchlist': 'ਵਾਚਲਿਸਟ',
  'nav.portfolio': 'ਪੋਰਟਫੋਲੀਓ',
  'nav.profile': 'ਪ੍ਰੋਫਾਈਲ',

  'auth.signin': 'ਸਾਈਨ ਇਨ',
  'auth.continue_as_guest': 'ਮਹਿਮਾਨ ਵਜੋਂ ਜਾਰੀ ਰੱਖੋ',
  'auth.signup': 'ਸਾਈਨ ਅੱਪ',
  'auth.required_title': 'ਸਾਈਨ ਇਨ ਦੀ ਲੋੜ ਹੈ',

  'share.open_in_app': 'ਐਪ ਵਿੱਚ ਖੋਲ੍ਹੋ',
  'share.get_app': 'Google Play ਤੋਂ ਐਪ ਪ੍ਰਾਪਤ ਕਰੋ',
  'share.continue_web': 'ਵੈੱਬ ਉੱਤੇ ਜਾਰੀ ਰੱਖੋ',
  'share.invalid': 'ਅਵੈਧ ਸਾਂਝਾ ਲਿੰਕ।',
  'share.opening': 'Algo Insight ਐਪ ਵਿੱਚ ਖੋਲ੍ਹਣ ਦੀ ਕੋਸ਼ਿਸ਼ ਕਰ ਰਿਹਾ ਹੈ…',
  'share.view_on_stock': 'ਇਸ ਸਟਾਕ ਨੂੰ Algo Insight ਉੱਤੇ ਵੇਖੋ।',
  'share.view_on_crypto': 'ਇਸ ਕ੍ਰਿਪਟੋ ਜੋੜੀ ਨੂੰ Algo Insight ਉੱਤੇ ਵੇਖੋ।',
  'share.tagline': 'AI-ਸੰਚਾਲਿਤ ਪੇਪਰ ਟਰੇਡਿੰਗ ਅਤੇ ਮਾਰਕੀਟ ਜਾਣਕਾਰੀ',
  'share.ios_soon': 'iOS ਐਪ ਜਲਦੀ ਆ ਰਹੀ ਹੈ। ਸਿਰਫ਼ ਪੇਪਰ ਟਰੇਡਿੰਗ — Algo Insight ਨਿਵੇਸ਼ ਸਲਾਹ ਨਹੀਂ ਦਿੰਦਾ।',

  'settings.title': 'ਸੈਟਿੰਗਾਂ',
};

const de: Dict = {
  'common.continue': 'Weiter',
  'common.back': 'Zurück',
  'common.skip': 'Überspringen',
  'common.save': 'Speichern',
  'common.cancel': 'Abbrechen',
  'common.next': 'Nächste',
  'common.done': 'Fertig',
  'common.loading': 'Wird geladen…',
  'common.retry': 'Wiederholen',
  'common.search': 'Suchen',

  'language.title': 'Wählen Sie Ihre Sprache',
  'language.subtitle': 'Sie können dies jederzeit in den Einstellungen ändern. KI-Analysen erscheinen in Ihrer Sprache.',
  'language.eyebrow': 'Schritt 1',
  'language.section_settings': 'Sprache',
  'language.section_settings_desc': 'App- und KI-Sprache',

  'nav.dashboard': 'Start',
  'nav.charts': 'Charts',
  'nav.watchlist': 'Watchlist',
  'nav.portfolio': 'Portfolio',
  'nav.profile': 'Profil',

  'auth.signin': 'Anmelden',
  'auth.continue_as_guest': 'Als Gast fortfahren',
  'auth.signup': 'Registrieren',
  'auth.required_title': 'Anmeldung erforderlich',

  'share.open_in_app': 'In der App öffnen',
  'share.get_app': 'App bei Google Play laden',
  'share.continue_web': 'Im Browser fortfahren',
  'share.invalid': 'Ungültiger Freigabelink.',
  'share.opening': 'Versuche, dies in der Algo Insight App zu öffnen…',
  'share.view_on_stock': 'Diese Aktie in Algo Insight ansehen.',
  'share.view_on_crypto': 'Dieses Krypto-Paar in Algo Insight ansehen.',
  'share.tagline': 'KI-gestütztes Paper-Trading & Marktanalysen',
  'share.ios_soon': 'iOS App kommt bald. Nur Paper-Trading — Algo Insight gibt keine Anlageberatung.',

  'settings.title': 'Einstellungen',
};

const es: Dict = {
  'common.continue': 'Continuar',
  'common.back': 'Atrás',
  'common.skip': 'Omitir',
  'common.save': 'Guardar',
  'common.cancel': 'Cancelar',
  'common.next': 'Siguiente',
  'common.done': 'Listo',
  'common.loading': 'Cargando…',
  'common.retry': 'Reintentar',
  'common.search': 'Buscar',

  'language.title': 'Elige tu idioma',
  'language.subtitle': 'Puedes cambiarlo en cualquier momento en Ajustes. Los análisis de IA aparecerán en tu idioma.',
  'language.eyebrow': 'Paso 1',
  'language.section_settings': 'Idioma',
  'language.section_settings_desc': 'Idioma de la app y de la IA',

  'nav.dashboard': 'Inicio',
  'nav.charts': 'Gráficos',
  'nav.watchlist': 'Lista',
  'nav.portfolio': 'Cartera',
  'nav.profile': 'Perfil',

  'auth.signin': 'Iniciar sesión',
  'auth.continue_as_guest': 'Continuar como invitado',
  'auth.signup': 'Crear cuenta',
  'auth.required_title': 'Inicio de sesión requerido',

  'share.open_in_app': 'Abrir en la app',
  'share.get_app': 'Descargar en Google Play',
  'share.continue_web': 'Continuar en el navegador',
  'share.invalid': 'Enlace de compartir no válido.',
  'share.opening': 'Intentando abrir esto en la app Algo Insight…',
  'share.view_on_stock': 'Ver esta acción en Algo Insight.',
  'share.view_on_crypto': 'Ver este par cripto en Algo Insight.',
  'share.tagline': 'Trading en papel y análisis de mercado con IA',
  'share.ios_soon': 'App iOS próximamente. Solo trading en papel — Algo Insight no ofrece asesoramiento de inversión.',

  'settings.title': 'Ajustes',
};

const pt: Dict = {
  'common.continue': 'Continuar',
  'common.back': 'Voltar',
  'common.skip': 'Pular',
  'common.save': 'Salvar',
  'common.cancel': 'Cancelar',
  'common.next': 'Próximo',
  'common.done': 'Concluído',
  'common.loading': 'Carregando…',
  'common.retry': 'Tentar novamente',
  'common.search': 'Pesquisar',

  'language.title': 'Escolha o seu idioma',
  'language.subtitle': 'Pode alterar isto a qualquer momento nas Definições. As análises de IA aparecerão no seu idioma.',
  'language.eyebrow': 'Passo 1',
  'language.section_settings': 'Idioma',
  'language.section_settings_desc': 'Idioma da app e da IA',

  'nav.dashboard': 'Início',
  'nav.charts': 'Gráficos',
  'nav.watchlist': 'Lista',
  'nav.portfolio': 'Carteira',
  'nav.profile': 'Perfil',

  'auth.signin': 'Iniciar sessão',
  'auth.continue_as_guest': 'Continuar como convidado',
  'auth.signup': 'Criar conta',
  'auth.required_title': 'Início de sessão necessário',

  'share.open_in_app': 'Abrir na app',
  'share.get_app': 'Obter a app na Google Play',
  'share.continue_web': 'Continuar na web',
  'share.invalid': 'Link de partilha inválido.',
  'share.opening': 'A tentar abrir isto na app Algo Insight…',
  'share.view_on_stock': 'Ver esta ação em Algo Insight.',
  'share.view_on_crypto': 'Ver este par cripto em Algo Insight.',
  'share.tagline': 'Paper trading e análises de mercado com IA',
  'share.ios_soon': 'App iOS em breve. Apenas paper trading — Algo Insight não fornece aconselhamento de investimento.',

  'settings.title': 'Definições',
};

export const resources: Record<LangCode, { translation: Dict }> = {
  en: { translation: en },
  hi: { translation: hi },
  ta: { translation: ta },
  te: { translation: te },
  mr: { translation: mr },
  bn: { translation: bn },
  gu: { translation: gu },
  kn: { translation: kn },
  ml: { translation: ml },
  pa: { translation: pa },
  de: { translation: de },
  es: { translation: es },
  pt: { translation: pt },
};
