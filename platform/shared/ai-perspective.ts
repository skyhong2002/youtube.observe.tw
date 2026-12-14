/** Generation vocabulary. Historical prose remains available separately from chart buckets. */
export const perspectiveAngles = ['台灣','中國','美國','事實報導','引述說法','多方並陳','中立','無法判斷'] as const;
export const perspectiveCamps = ['泛藍','泛綠','泛白','泛紅','不涉及政黨','中立','引述說法','多方並陳','無法判斷'] as const;

const camps = new Map([
    ['民進黨','泛綠'],['民主進步黨','泛綠'],['泛綠','泛綠'],['綠營','泛綠'],
    ['國民黨','泛藍'],['中國國民黨','泛藍'],['泛藍','泛藍'],['藍營','泛藍'],
    ['民眾黨','泛白'],['台灣民眾黨','泛白'],['泛白','泛白'],['白營','泛白'],
    ['中共','泛紅'],['中國共產黨','泛紅'],['泛紅','泛紅']
]);
const unspecified = new Set(['','無法判斷','不明','未知','未提及','證據不足','無']);
const neutral = new Set(['中立','無特別陣營','無特定陣營','無明顯偏向']);
type Dimension = 'angle' | 'camp';

// Only an exact label can support an attribution. A mention, criticism or comparison cannot.
export function perspectiveLabel(value:string, dimension:Dimension):string {
    const raw = value.trim().replaceAll('臺','台').replace(/。$/,'');
    if (unspecified.has(raw)) return '無法判斷';
    if (neutral.has(raw)) return '中立';
    if (raw === '不適用') return dimension === 'camp' ? '不涉及政黨' : '不適用';
    const vocabulary:readonly string[] = dimension === 'camp' ? perspectiveCamps : perspectiveAngles;
    if (vocabulary.includes(raw)) return raw;
    const key = raw.replace(/^偏向?/,'').replace(/(觀點|角度|立場|陣營)$/,'');
    return dimension === 'camp' ? camps.get(key) ?? '其他描述'
        : ['台灣','中國','美國'].includes(key) ? key : '其他描述';
}

// For older reports, label only a concrete subject corroborated by the event category.
// These are topic descriptions, never claims of neutrality, motive or endorsement.
const subjects: [RegExp, RegExp, string][] = [
    [/災害|地震|氣象|天氣|氣候|防災/, /地震|強震|震度|震央|餘震/, '地震災情'],
    [/氣象|天氣|氣候|災害/, /颱風|陣雨|降雨|氣溫|冷氣團|低溫|寒流|降溫|冷空氣|大雨/, '天氣變化'],
    [/事故|交通|社會|災害/, /車禍|追撞|相撞|翻覆|肇逃|撞死|車輛失控/, '交通事故'],
    [/交通|事故|社會/, /列車|停駛|誤點|停飛|航班|電車線/, '交通影響'],
    [/災害|事故|社會|爆炸|火災/, /爆炸|火警|火災|大火|起火/, '事故災情'],
    [/社會|司法|案件|治安|犯罪|人物/, /悼念|哀悼|追思|告別式|送別|喪父|父喪|死訊|緬懷/, '家屬與悼念'],
    [/社會|司法|案件|治安|犯罪/, /命案|盜領|偷拍|竊盜|偷竊|竊案|勒索|詐騙|洗錢|涉虐|遭逮|遇害|受害者|傷人|嫌犯|嫌疑人/, '案件進展'],
    [/^(娛樂|演藝活動|體育|運動)$/, /演唱|演出|開唱|演藝|演唱會|比賽|球賽|奪冠/, '文體活動'],
    [/財經|產業|金融|股市|台股|房市|經濟|理財|房地產/, /股價|股市|台股|房價|收盤|成交量|大跌|漲停|跌停|股利|財報/, '市場行情'],
];
const publicAffairs = /政黨|政治|外交|兩岸|國安|國防|選舉|選務|選戰|選將|驗票|選票|候選|黨|政見|立委|議員|政府|市府|行政院|立法院|總統|市長|縣長|議長|部長|官員|民代|罷免|公投|政策|施政|改革|藍綠|藍白|綠營|藍營|白營|朝野|修法|國會|抗議|國台辦|國務院|統戰|軍事|戰爭|軍方|青鳥|泛藍|泛綠|泛白|泛紅|問責|卸責|爭議/;
const commentary = /專家|學者|示警|呼籲|建議|指示|下令|宣稱|表示|指出|批評|示威|遊行|集會|聲援|主張|質疑|反彈|布局|攻防|互嗆|被指|傳出|討公道|救市|評論|分析|喊話|回應|反駁|倡議|抗爭|論戰|發言|反對|支持/;
const factualCategory = /地方|國際|社會|財經|娛樂|體育|氣象|天氣|生活|兩岸|健康|科技|文化|交通|司法|法律|災害|事故|教育|產業|金融|市場|醫療|環境|房市|股市/;
const endorsement = /支持|力挺|背書|贊成|認同|擁護|挺|支持度/;
type Fields = {angle:string; camp:string; title:string; description:string; category:string; focus?:string};
export function eventPerspective({angle,camp,title,description,category,focus}:Fields) {
    // A quoted or multi-view headline does not prove the publisher endorses
    // the named camp. Keep the source fields intact and correct this only for
    // distributions and presentation.
    const attributed = commentary.test(title+' '+description);
    const displayCamp = camp.startsWith('泛') && !endorsement.test(title+' '+description)
        ? ((angle === '引述說法' || angle === '多方並陳') ? angle : attributed ? '引述說法' : '中立')
        : camp;
    const original = {angle,camp:displayCamp,focus,derived:false};
    const unknownAngle = angle === '無法判斷', unknownCamp = camp === '無法判斷';
    if (focus || !category || !title || !description || !(unknownAngle || unknownCamp)) return original;
    if (!unknownCamp && camp !== '中立' && camp !== '不涉及政黨') return original;
    const text = [category,title,description,angle,camp].join(' ');
    if (publicAffairs.test(text)) return original;
    const subject = subjects.find(([kind,detail])=>kind.test(category) && detail.test(title+' '+description));
    const isWeatherForecast = /氣象|天氣/.test(category) && /預測/.test(title+' '+description);
    const factCanDerive = unknownAngle && subject && factualCategory.test(category) &&
        (!commentary.test(title+' '+description) || isWeatherForecast);
    const campCanDerive = unknownCamp && (factualCategory.test(category) || !!subject);
    if (!factCanDerive && !campCanDerive) return original;
    return {
        angle:factCanDerive ? '事實報導' : angle,
        ...(subject ? {focus:subject[2]} : {}),
        camp:unknownCamp ? '不涉及政黨' : camp,
        derived:true,
    };
}
