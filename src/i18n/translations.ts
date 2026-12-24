/**
 * All UI translations live in one file for easier maintenance.
 * Only the share page and the Tools screen are translated; the rest of the app
 * is English. The language follows the device, and missing keys fall back to
 * English. Add a key here only together with the screen that uses it.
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
  'nav.tools': 'Tools',
  'tools.custom-backtest': 'Custom Backtest',
  'tools.preset-backtest': 'Preset Backtest',
  'tools.journal': 'Trade Journal',
  'tools.margin': 'Custom Margin',
  'tools.breadth': 'Advance/Decline',
  'tools.market.stocks': 'Stocks',
  'tools.market.fno': 'F&O',
  'tools.market.crypto': 'Crypto',

  'share.open_in_app': 'Open in App',
  'share.get_app': 'Get the App',
  'share.continue_web': 'Continue on Web',
  'share.invalid': 'Invalid share link.',
  'share.opening': 'Trying to open this in the Algo Insight app…',
  'share.tagline': 'AI-powered paper trading & market insights',
  'share.ios_soon': 'Paper trading only — Algo Insight does not provide investment advice.',
};

const hi: Dict = {
  'share.open_in_app': 'ऐप में खोलें',
  'share.get_app': 'ऐप डाउनलोड करें',
  'share.continue_web': 'वेब पर जारी रखें',
  'share.invalid': 'अमान्य शेयर लिंक।',
  'share.opening': 'इसे Algo Insight ऐप में खोलने का प्रयास कर रहे हैं…',
  'share.tagline': 'AI-संचालित पेपर ट्रेडिंग और बाज़ार विश्लेषण',
  'share.ios_soon': 'केवल पेपर ट्रेडिंग — Algo Insight निवेश सलाह नहीं देता।',
};

const ta: Dict = {
  'share.open_in_app': 'பயன்பாட்டில் திற',
  'share.get_app': 'ஆப்பைப் பெறுக',
  'share.continue_web': 'வலையில் தொடரவும்',
  'share.invalid': 'தவறான பகிர்வு இணைப்பு.',
  'share.opening': 'Algo Insight பயன்பாட்டில் திறக்க முயற்சிக்கிறது…',
  'share.tagline': 'AI-இயங்கும் பேப்பர் வர்த்தகம் மற்றும் சந்தை நுண்ணறிவு',
  'share.ios_soon': 'பேப்பர் வர்த்தகம் மட்டுமே — Algo Insight முதலீட்டு ஆலோசனை வழங்காது.',
};

const te: Dict = {
  'share.open_in_app': 'యాప్‌లో తెరువు',
  'share.get_app': 'యాప్‌ను పొందండి',
  'share.continue_web': 'వెబ్‌లో కొనసాగించు',
  'share.invalid': 'చెల్లని షేర్ లింక్.',
  'share.opening': 'Algo Insight యాప్‌లో తెరవడానికి ప్రయత్నిస్తోంది…',
  'share.tagline': 'AI ఆధారిత పేపర్ ట్రేడింగ్ & మార్కెట్ అంతర్దృష్టులు',
  'share.ios_soon': 'పేపర్ ట్రేడింగ్ మాత్రమే — Algo Insight పెట్టుబడి సలహా ఇవ్వదు.',
};

const mr: Dict = {
  'share.open_in_app': 'ॲपमध्ये उघडा',
  'share.get_app': 'ॲप डाउनलोड करा',
  'share.continue_web': 'वेबवर सुरू ठेवा',
  'share.invalid': 'अवैध शेअर लिंक.',
  'share.opening': 'Algo Insight ॲपमध्ये उघडण्याचा प्रयत्न करत आहे…',
  'share.tagline': 'AI-संचालित पेपर ट्रेडिंग आणि बाजार अंतर्दृष्टी',
  'share.ios_soon': 'फक्त पेपर ट्रेडिंग — Algo Insight गुंतवणूक सल्ला देत नाही.',
};

const bn: Dict = {
  'share.open_in_app': 'অ্যাপে খুলুন',
  'share.get_app': 'অ্যাপ ডাউনলোড করুন',
  'share.continue_web': 'ওয়েবে চালিয়ে যান',
  'share.invalid': 'অবৈধ শেয়ার লিঙ্ক।',
  'share.opening': 'Algo Insight অ্যাপে খুলতে চেষ্টা করছে…',
  'share.tagline': 'AI-চালিত পেপার ট্রেডিং এবং বাজার বিশ্লেষণ',
  'share.ios_soon': 'শুধুমাত্র পেপার ট্রেডিং — Algo Insight বিনিয়োগ পরামর্শ দেয় না।',
};

const gu: Dict = {
  'share.open_in_app': 'ઍપમાં ખોલો',
  'share.get_app': 'ઍપ મેળવો',
  'share.continue_web': 'વેબ પર ચાલુ રાખો',
  'share.invalid': 'અમાન્ય શેર લિંક.',
  'share.opening': 'Algo Insight ઍપમાં ખોલવાનો પ્રયાસ કરી રહ્યું છે…',
  'share.tagline': 'AI-સંચાલિત પેપર ટ્રેડિંગ અને માર્કેટ આંતરદૃષ્ટિ',
  'share.ios_soon': 'ફક્ત પેપર ટ્રેડિંગ — Algo Insight રોકાણ સલાહ આપતું નથી.',
};

const kn: Dict = {
  'share.open_in_app': 'ಆ್ಯಪ್‌ನಲ್ಲಿ ತೆರೆಯಿರಿ',
  'share.get_app': 'ಆ್ಯಪ್ ಪಡೆಯಿರಿ',
  'share.continue_web': 'ವೆಬ್‌ನಲ್ಲಿ ಮುಂದುವರಿಸಿ',
  'share.invalid': 'ಅಮಾನ್ಯ ಶೇರ್ ಲಿಂಕ್.',
  'share.opening': 'Algo Insight ಆ್ಯಪ್‌ನಲ್ಲಿ ತೆರೆಯಲು ಪ್ರಯತ್ನಿಸುತ್ತಿದೆ…',
  'share.tagline': 'AI-ಚಾಲಿತ ಪೇಪರ್ ಟ್ರೇಡಿಂಗ್ ಮತ್ತು ಮಾರುಕಟ್ಟೆ ಒಳನೋಟಗಳು',
  'share.ios_soon': 'ಕೇವಲ ಪೇಪರ್ ಟ್ರೇಡಿಂಗ್ — Algo Insight ಹೂಡಿಕೆ ಸಲಹೆ ನೀಡುವುದಿಲ್ಲ.',
};

const ml: Dict = {
  'share.open_in_app': 'ആപ്പിൽ തുറക്കുക',
  'share.get_app': 'ആപ്പ് നേടുക',
  'share.continue_web': 'വെബിൽ തുടരുക',
  'share.invalid': 'അസാധുവായ ഷെയർ ലിങ്ക്.',
  'share.opening': 'Algo Insight ആപ്പിൽ തുറക്കാൻ ശ്രമിക്കുന്നു…',
  'share.tagline': 'AI-പവർഡ് പേപ്പർ ട്രേഡിംഗും മാർക്കറ്റ് ഉൾക്കാഴ്ചകളും',
  'share.ios_soon': 'പേപ്പർ ട്രേഡിംഗ് മാത്രം — Algo Insight നിക്ഷേപ ഉപദേശം നൽകുന്നില്ല.',
};

const pa: Dict = {
  'share.open_in_app': 'ਐਪ ਵਿੱਚ ਖੋਲ੍ਹੋ',
  'share.get_app': 'ਐਪ ਪ੍ਰਾਪਤ ਕਰੋ',
  'share.continue_web': 'ਵੈੱਬ ਉੱਤੇ ਜਾਰੀ ਰੱਖੋ',
  'share.invalid': 'ਅਵੈਧ ਸਾਂਝਾ ਲਿੰਕ।',
  'share.opening': 'Algo Insight ਐਪ ਵਿੱਚ ਖੋਲ੍ਹਣ ਦੀ ਕੋਸ਼ਿਸ਼ ਕਰ ਰਿਹਾ ਹੈ…',
  'share.tagline': 'AI-ਸੰਚਾਲਿਤ ਪੇਪਰ ਟਰੇਡਿੰਗ ਅਤੇ ਮਾਰਕੀਟ ਜਾਣਕਾਰੀ',
  'share.ios_soon': 'ਸਿਰਫ਼ ਪੇਪਰ ਟਰੇਡਿੰਗ — Algo Insight ਨਿਵੇਸ਼ ਸਲਾਹ ਨਹੀਂ ਦਿੰਦਾ।',
};

const de: Dict = {
  'share.open_in_app': 'In der App öffnen',
  'share.get_app': 'App herunterladen',
  'share.continue_web': 'Im Browser fortfahren',
  'share.invalid': 'Ungültiger Freigabelink.',
  'share.opening': 'Versuche, dies in der Algo Insight App zu öffnen…',
  'share.tagline': 'KI-gestütztes Paper-Trading & Marktanalysen',
  'share.ios_soon': 'Nur Paper-Trading — Algo Insight gibt keine Anlageberatung.',
};

const es: Dict = {
  'share.open_in_app': 'Abrir en la app',
  'share.get_app': 'Descargar la app',
  'share.continue_web': 'Continuar en el navegador',
  'share.invalid': 'Enlace de compartir no válido.',
  'share.opening': 'Intentando abrir esto en la app Algo Insight…',
  'share.tagline': 'Trading en papel y análisis de mercado con IA',
  'share.ios_soon': 'Solo trading en papel — Algo Insight no ofrece asesoramiento de inversión.',
};

const pt: Dict = {
  'share.open_in_app': 'Abrir na app',
  'share.get_app': 'Obter a app',
  'share.continue_web': 'Continuar na web',
  'share.invalid': 'Link de partilha inválido.',
  'share.opening': 'A tentar abrir isto na app Algo Insight…',
  'share.tagline': 'Paper trading e análises de mercado com IA',
  'share.ios_soon': 'Apenas paper trading — Algo Insight não fornece aconselhamento de investimento.',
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
