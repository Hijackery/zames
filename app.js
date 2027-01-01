const SANS='system-ui,-apple-system,"Segoe UI",Roboto,sans-serif';
const MONO='"SFMono-Regular",Consolas,"Liberation Mono",monospace';
const $=id=>document.getElementById(id);
const cv=$('map'),g=cv.getContext('2d'),tip=$('tip'),mapPop=$('mapPop');
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
let calm=false;try{calm=localStorage.getItem('zames-calm')==='1'}catch(e){}
const reduceMotion=()=>calm||!!(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pluralRules=new Intl.PluralRules('ru');
function plural(n,one,few,many){const c=pluralRules.select(Math.abs(n));return c==='one'?one:c==='few'?few:many}
// Класс w-space определяется регионом SDE: A-R* → C1 … F-R* → C6, G → Thera, H → Shattered, K → Drifter hives.
const WH_REGION_CLASS={A:'C1',B:'C2',C:'C3',D:'C4',E:'C5',F:'C6',G:'Thera',H:'C13',K:'Drifter'};
const WH_CLASS_ORDER=['C1','C2','C3','C4','C5','C6','Thera','C13','Drifter'];
const WH_CLASS_TIP={C1:'C1 · спокойный класс',C2:'C2 · лёгкий класс',C3:'C3 · средний класс',C4:'C4 · сложный класс',C5:'C5 · опасный класс',C6:'C6 · смертельный класс',Thera:'Thera · торговый хаб червоточин',C13:'C13 · разрушенные системы',Drifter:'Drifter hives · системы дрифтеров'};
function whClassOf(region,name){
  const m=/^([A-Z])-R\d{5}$/.exec(String(region||'').trim().toUpperCase());
  if(m&&WH_REGION_CLASS[m[1]]) return WH_REGION_CLASS[m[1]];
  const nm=String(name||'');
  if(/^thera$/i.test(nm)) return 'Thera';
  if(/sentinel|barbican|vidette|conflux|redoubt/i.test(nm)) return 'Drifter';
  if(/^J0\d{5}$/i.test(nm)) return 'C13';
  return 'Прочее';
}
function whClassTip(cls){return WH_CLASS_TIP[cls]||cls}
function whClassSort(a,b){const ia=WH_CLASS_ORDER.indexOf(a),ib=WH_CLASS_ORDER.indexOf(b);return (ia<0?99:ia)-(ib<0?99:ib)}
function isWormholeRegion(r){return /^[A-Z]-R\d{5}$/.test(r)||/^[A-Z0-9]{3,4}-[A-Z0-9]{1,2}$/.test(r)||WH_CLASS_ORDER.includes(r)||r==='Прочее'}
function isWhSystem(id){const s=sys.get(+id);return s?!!s.wh:(+id>=31000000||isWormholeRegion(info(id).region||''))}
function isWormholeSystem(id){return isWhSystem(id)}
function inFeed(o){if(wormholeMode) return eventKind(o)==='f'&&isWormholeSystem(o.system_id);return !isWormholeSystem(o.system_id)}
function eventKind(o){if(!o) return 'f';if(Array.isArray(o.trail)) return 'g';return (o.type==='camp'||Array.isArray(o.attackers))?'c':'f'}

let sys=new Map(),gatePts=null,adj=new Map(),regions=[];
let whGrid=null;
let st={loaded:false,error:false,active:[],gangs:[],camps:[],heat:[],heat_by:null,heat_window:30,heat_periods:null,names:{},ended:[],rule:[10,20],gang_rule:[3,40],feed_ok:false};
let feedMode='active';
let feedSort='time';
try{const s=localStorage.getItem('zames-feed-sort');if(['time','isk','pilots'].includes(s)) feedSort=s}catch(e){}
function sortFeedList(list,timeKey){
  const arr=(list||[]).slice();
  if(feedSort==='isk') arr.sort((a,b)=>(+b.isk||0)-(+a.isk||0)||(+b.kills||0)-(+a.kills||0));
  else if(feedSort==='pilots') arr.sort((a,b)=>(+b.pilots||0)-(+a.pilots||0)||(+b.kills||0)-(+a.kills||0));
  else if(timeKey) arr.sort((a,b)=>(+(b[timeKey])||0)-(+(a[timeKey])||0));
  return arr;
}
let view={k:1,x:0,y:0},anim=null,raf=0;
const I18N={ru:{lang:'EN',search:'Поиск системы',hotspots:'Горячие точки',history:'История',summary:'Сводка',timeline:'Таймлайн',damage:'Урон',composition:'Состав',watch:'Следить',unwatch:'Не следить',print:'Печать',copyLink:'Копировать ссылку',toMap:'К карте',title:'Где сейчас замес?',brandSub:'Мониторинг боёв New Eden · by DarkSide',skipToFeed:'К ленте боёв',connecting:'Подключение',addReport:'+ Отчёт',feed:'Лента боёв',filters:'Фильтры',legend:'Легенда',settings:'Настройки',help:'Справка',report:'Отчёт',close:'Закрыть',map:'Карта',minimap:'Миникарта',zoomIn:'Приблизить',zoomOut:'Отдалить',mapFull:'Карта на весь экран',saveView:'Сохранить вид карты',restoreView:'Восстановить вид карты',saveViewShort:'С',restoreViewShort:'В',heatToggle:'Тепловая карта потерь',labelsToggle:'Подписи систем',minimapToggle:'Миникарта',theme:'Сменить тему',settingsOpen:'Настройки',mapLoading:'Загрузка карты…',hide:'Скрыть',sortFeed:'Сортировка ленты',fullAccess:'Полный доступ',passwordPrompt:'Для доступа к данным введите пароль DarkSide.',loginEve:'Войти через EVE',noSso:'SSO не настроен на сервере.',mapWormholes:'Карта червоточин',mainMap:'Основная карта',logout:'Выйти',loginTitle:'Вход через EVE',eveCharacterNeeded:'Для доступа к ресурсу нужен персонаж EVE Online.',mapFilters:'Фильтры карты',openFilters:'Открыть фильтры',helpTitle:'Справка по карте и ленте',settingsTitle:'Настройки',createReport:'Создать battle report'},en:{lang:'RU',search:'Search system',hotspots:'Hotspots',history:'History',summary:'Summary',timeline:'Timeline',damage:'Damage',composition:'Composition',watch:'Watch',unwatch:'Unwatch',print:'Print',copyLink:'Copy link',toMap:'To map',title:'Where is the fight?',brandSub:'New Eden battle monitor · by DarkSide',skipToFeed:'To battle feed',connecting:'Connecting',addReport:'+ Report',feed:'Battle feed',filters:'Filters',legend:'Legend',settings:'Settings',help:'Help',report:'Report',close:'Close',map:'Map',minimap:'Minimap',zoomIn:'Zoom in',zoomOut:'Zoom out',mapFull:'Fullscreen map',saveView:'Save map view',restoreView:'Restore map view',saveViewShort:'S',restoreViewShort:'R',heatToggle:'Loss heatmap',labelsToggle:'System labels',minimapToggle:'Minimap',theme:'Change theme',settingsOpen:'Settings',mapLoading:'Loading map…',hide:'Hide',sortFeed:'Feed sort',fullAccess:'Full access',passwordPrompt:'Enter the DarkSide password to access data.',loginEve:'Sign in with EVE',noSso:'SSO is not configured on the server.',mapWormholes:'Wormhole map',mainMap:'Main map',logout:'Sign out',loginTitle:'Sign in with EVE',eveCharacterNeeded:'An EVE Online character is required to access this resource.',mapFilters:'Map filters',openFilters:'Open filters',helpTitle:'Map and feed help',settingsTitle:'Settings',createReport:'Create battle report'}};
let uiLang=localStorage.getItem('zames-lang')||'ru';
function t(key){return (I18N[uiLang]&&I18N[uiLang][key])||key}
// Runtime Russian->English dictionary for UI text (EVE names stay as-is).
var EN_TEXT={
"где сейчас замес? — карта боёв eve online":"Where is the fight? — EVE Online battle map",
"где сейчас замес?":"Where is the fight?",
"мониторинг боёв new eden · by darkside":"New Eden battle monitor · by DarkSide",
"мониторинг боёв new eden":"New Eden battle monitor",
"к ленте боёв":"To battle feed",
"+ отчёт":"+ Report",
"создать свой battle report":"Create custom battle report",
"создать battle report":"Create battle report",
"статус ленты и серверов eve online":"Feed and EVE Online server status",
"статус ленты":"Feed status",
"статус eve online временно недоступен":"EVE Online status is temporarily unavailable",
"статус eve online ↗":"EVE Online status ↗",
"статус eve online":"EVE Online status",
"для доступа к данным введите пароль darkside.":"Enter the DarkSide password to access data.",
"для доступа к данным введите пароль darkside":"Enter the DarkSide password to access data",
"для доступа к ресурсу нужен персонаж eve online.":"An EVE Online character is required to access this resource.",
"для доступа к ресурсу нужен персонаж eve online":"An EVE Online character is required to access this resource",
"sso не настроен на сервере.":"SSO is not configured on the server.",
"sso не настроен на сервере":"SSO is not configured on the server",
"введите пароль darkside для полного доступа":"Enter the DarkSide password for full access",
"введите пароль darkside, чтобы увидеть ленту боёв":"Enter the DarkSide password to view the battle feed",
"введите пароль darkside, чтобы увидеть ленту":"Enter the DarkSide password to view the feed",
"базовый доступ: без статистики и расширенных данных":"Basic access: no stats or extended data",
"доступ ограничен":"access limited",
"тема оформления":"Color theme",
"тёмная":"dark",
"справка по карте и ленте":"Map and feed help",
"как считаются события и как читать карточки":"how events are counted and how to read cards",
"таймлайн":"Timeline",
"фильтры":"Filters",
"миникарта: клик перемещает вид":"Minimap: click to move the view",
"карта на весь экран":"Fullscreen map",
"карта new eden":"New Eden map",
"карта червоточин":"Wormhole map",
"основная карта":"Main map",
"сохранить вид карты":"Save map view",
"восстановить вид карты":"Restore map view",
"вид карты сохранён":"Map view saved",
"тепловая карта потерь":"Loss heatmap",
"тепловая карта включена":"Heatmap on",
"тепловая карта скрыта":"Heatmap hidden",
"подписи систем включены":"System labels on",
"подписи систем скрыты":"System labels hidden",
"подписи систем":"System labels",
"выйти из полноэкранного режима":"Exit fullscreen",
"не удалось перейти в полный экран":"Could not enter fullscreen",
"полный экран недоступен в этом браузере":"Fullscreen is not available in this browser",
"сортировка ленты":"Feed sorting",
"карта не загрузилась — повтор через":"Map failed to load — retrying in",
"нет связи с сервером. повтор через":"No connection to server. Retrying in",
"сбросить":"Reset",
"показать легенду":"Show legend",
"скрыть легенду":"Hide legend",
"активные события и история":"Active events and history",
"активные бои, ганги и кемпы на карте":"Active fights, gangs and camps on the map",
"бои":"Fights",
"бой":"Fight",
"ганги":"Gangs",
"ганг":"Gang",
"кемпы":"Camps",
"кемп":"Camp",
"завершённые бои из кэша сервера":"Finished fights from server cache",
"крупные бои":"Large fights",
"крупный бой":"Large fight",
"крупное":"Large",
"сейчас":"Now",
"история":"History",
"поиск":"Search",
"горячие точки":"Hotspots",
"ганги рядом":"Gangs nearby",
"поиск по системе и история событий":"Search system and event history",
"название системы или регион":"System or region name",
"альянс":"Alliance",
"альянсы":"Alliances",
"корпорация":"Corporation",
"корпорации":"Corporations",
"корабль":"Ship",
"корабли":"Ships",
"пилоты ≥":"pilots ≥",
"потери ≥":"losses ≥",
"показывать кемпы":"Show camps",
"скрыть события альянса darkside":"Hide DarkSide alliance events",
"darkside не скрыт":"DarkSide not hidden",
"название":"Name",
"фильтр":"Filter",
"фильтр по альянсу":"Filter by alliance",
"фильтр по кораблю":"Filter by ship",
"фильтр по корпорации":"Filter by corporation",
"фильтр по альянсу «":"Filter by alliance “",
"фильтр по кораблю «":"Filter by ship “",
"фильтр по региону «":"Filter by region “",
"фильтр по альянсу снят":"Alliance filter cleared",
"фильтр по кораблю снят":"Ship filter cleared",
"фильтр: только события с капиталами":"Filter: capital events only",
"клик по стороне или кораблю включает фильтр":"Click a side or ship to apply the filter",
"нажмите, чтобы показать только события с капиталами":"click to show only capital events",
"нажмите, чтобы сменить":"click to change",
"нажмите, чтобы изменить":"click to edit",
"показать ещё":"Show more",
"+ ещё":"+ more",
"показать события с кораблём":"Show events with this ship",
"показать систему на карте":"Show system on map",
"на карте":"On map",
"открыть":"Open",
"открыть альянс":"Open alliance",
"открыть килл на zkillboard":"open killmail on zKillboard",
"пилот на zkillboard":"Pilot on zKillboard",
"ещё действия":"More actions",
"скачать событие в json":"Download event as JSON",
"скопировать краткий отчёт":"Copy short report",
"скачать json":"Download JSON",
"json скачан":"JSON downloaded",
"не удалось скачать json":"Could not download JSON",
"не удалось скопировать отчёт":"Could not copy report",
"ссылка на бой скопирована":"Fight link copied",
"не удалось скопировать ссылку":"Could not copy link",
"открыть отчёт по этому бою":"open the report for this fight",
"последний":"last",
"аттакаров":"attackers",
"жертвы":"victims",
"жертв за час":"victims per hour",
"флот в киллмейлах":"Fleet in killmails",
"корпуса не указаны в киллмейлах":"corporations not listed in killmails",
"корпорации не указаны":"corporations not specified",
"без альянса":"no alliance",
"описание":"Description",
"маршрут":"Route",
"маршрут до":"Route to",
"маршрут на карте скрыт":"Route hidden on map",
"путь":"route",
"ход":"course",
"длина пути ганга по вратам":"Gang route length in gates",
"вы в этой системе":"You are in this system",
"вы здесь":"You are here",
"мой маршрут":"My route",
"фиты потерянных кораблей":"Fits of lost ships",
"минимальная стоимость":"Minimum value",
"обозначения на карте":"Map legend",
"управление картой":"Map controls",
"режим карты":"Map mode",
"карточка события на карте":"Event card on the map",
"интерактивная карта систем и боёв eve online":"Interactive map of EVE Online systems and fights",
"логотип альянса darkside":"DarkSide alliance logo",
"darkside — на главную":"DarkSide — home",
"ваша текущая система по данным esi":"Your current system from ESI",
"ваша система":"your system",
"моя система":"My system",
"не дальше":"Within",
"не дальше n прыжков от выбранной системы; 0 — вся карта":"Within N jumps of the selected system; 0 — the whole map",
"от вашей системы":"from your system",
"от точки отсчёта":"from origin",
"прыжков":"jumps",
"прыжка":"jump",
"прыжок":"jump",
"кольцо — активный бой. пульсирует, пока бой идёт":"Ring — active fight. Pulses while the fight is ongoing.",
"кольцо — активный бой":"ring — active fight",
"квадрат — кемп: пилоты держат систему":"Square — camp: pilots hold the system",
"квадрат — кемп":"square — camp",
"линия — маршрут ганга по системам":"Line — gang route across systems",
"линия — путь ганга":"line — gang route",
"пятно — потери за выбранный период; чем больше ущерб, тем крупнее и ярче":"Spot — losses for the selected period; the more damage, the bigger and brighter.",
"пятно — потери за период":"spot — losses for period",
"размер и яркость зависят от ущерба":"Size and brightness depend on damage",
"классы: c1–c6, thera, c13, drifter":"Classes: C1–C6, Thera, C13, Drifter",
"ганги и кемпы не показываются":"Gangs and camps are not shown",
"классы червоточин c1–c6 и особые":"Wormhole classes C1–C6 and special",
"кольцо — активный бой, его размер растёт с числом потерь. пятно — потери за период. линия со стрелками — путь ганга по вратам":"Ring — active fight, its size grows with losses. Spot — losses for the period. Arrowed line — gang route through gates.",
"кольцо — активный бой, линия — путь ганга, квадрат — кемп. пятно — потери за выбранный период":"Ring — active fight, line — gang route, square — camp. Spot — losses for the selected period.",
"кольцо — активный бой, пятно — потери за период, линия — путь ганга. клик по системе или событию открывает карточку и показывает её в ленте":"Ring — active fight, spot — losses for the period, line — gang route. Click a system or event to open its card and show it in the feed.",
"системы сгруппированы по классу: c1–c6, thera, c13, drifter hives. ганги и кемпы не показываются.":"Systems are grouped by class: C1–C6, Thera, C13, Drifter hives. Gangs and camps are not shown.",
"системы сгруппированы по классу: c1–c6, thera, c13, drifter hives. ганги и кемпы не показываются":"Systems are grouped by class: C1–C6, Thera, C13, Drifter hives. Gangs and camps are not shown",
"режим червоточин: показаны только бои в червоточинах. ганги и кемпы скрыты":"Wormhole mode: only fights in wormholes are shown. Gangs and camps are hidden.",
"в режиме червоточин ганги и кемпы не отображаются":"gangs and camps are hidden in wormhole mode",
"только бои в червоточинах, без гангов и кемпов":"Only wormhole fights, no gangs or camps",
"червоточины":"Wormholes",
"c1 · спокойный класс":"C1 · calm class",
"c2 · лёгкий класс":"C2 · easy class",
"c3 · средний класс":"C3 · medium class",
"c4 · сложный класс":"C4 · hard class",
"c5 · опасный класс":"C5 · dangerous class",
"c6 · смертельный класс":"C6 · deadly class",
"c13 · разрушенные системы":"C13 · shattered systems",
"thera · торговый хаб червоточин":"Thera · wormhole trade hub",
"drifter hives · системы дрифтеров":"Drifter hives · drifter systems",
"последние киллы системы":"Latest system kills",
"киллы":"Kills",
"киллы по минутам":"Kills per minute",
"лента киллов недоступна":"Kill feed unavailable.",
"за последние часы киллов нет.":"No kills in recent hours.",
"загружаю последние киллы…":"Loading latest kills…",
"ближайшие системы":"Nearby systems",
"показаны сохранённые данные ленты":"Showing cached feed data",
"обновляю с сервера":"refreshing from server",
"данные устарели · обновлено":"data stale · updated",
"данные устарели":"data stale",
"лента молчит: нет данных от zkillboard — повторим через 15 с":"Feed is quiet: no data from zKillboard — retrying in 15 s",
"лента молчит: сервер не отвечает — повторю запрос автоматически":"Feed is quiet: server not responding — will retry automatically",
"все системы работают":"All systems operational",
"работает":"Operational",
"плановые работы":"Scheduled maintenance",
"запланировано":"Scheduled",
"обслуживание":"Maintenance",
"инциденты":"Incidents",
"расследуется":"Investigating",
"решено":"Resolved",
"критический сбой":"Critical incident",
"крупный сбой":"Major incident",
"частичные сбои":"Partial incidents",
"незначительные сбои":"Minor incidents",
"критическое":"Critical",
"незначительное":"Minor",
"новости и патчноуты на eveonline.com":"News and patch notes on eveonline.com",
"остальные компоненты":"Other components",
"замедление":"Time dilation",
"статус":"Status",
"данные":"Data",
"бегущая строка":"News ticker",
"бегущая строка и данные":"Ticker and data",
"здесь собраны события, цены и новости":"Events, prices and news in one place",
"сводка по карте и новости eve online":"Map summary and EVE Online news",
"сводка, события, цены plex и large skill injector из esi, статус tranquility, ущерб за час, топ альянсов, новости eve online и ваша система":"Summary, events, PLEX and Large Skill Injector prices from ESI, Tranquility status, hourly damage, top alliances, EVE Online news and your system.",
"общий ущерб":"Total damage",
"накопленные потери isk":"Cumulative ISK losses",
"самая дорогая потеря часа":"most expensive loss of the hour",
"больше всех теряют за час":"lose the most in an hour",
"рекорд":"Record",
"потери по":"Losses by",
"battle report недоступен":"battle report unavailable",
"отчёт не найден, ссылка отозвана или срок её действия истёк.":"report not found: the link was revoked or its lifetime expired.",
"событие уже покинуло ленту боёв. откройте карту, чтобы увидеть актуальные бои.":"the event has left the battle feed. Open the map to see current fights.",
"загружаю данные боя…":"Loading battle data…",
"не удалось получить данные боя. повторите запрос.":"could not load battle data. Try again.",
"свой battle report":"Custom battle report",
"отчёт создан вручную. киллмейлы для этого интервала не подгружались.":"Report created manually. Killmails for this interval were not loaded.",
"к карте":"To map",
"на карту":"To map",
"← к карте":"← To map",
"← на карту":"← To map",
"↑ к карте":"↑ To map",
"раздел отчёта":"Report section",
"эффективность":"Efficiency",
"эффективность сторон":"Side efficiency",
"isk-эффективность":"ISK efficiency",
"isk-эффективность стороны":"Side ISK efficiency",
"% isk-эффективность":"% ISK efficiency",
"% к прошлому часу":"% vs last hour",
"как считается isk-эффективность":"How ISK efficiency is calculated",
"isk-эффективность — доля ущерба, нанесённого противнику, от общего ущерба боя. расчёт по киллмейлам, поэтому стороны с малым числом потерь могут выглядеть выгоднее":"ISK efficiency is the share of damage dealt to the enemy out of total battle damage. It is based on killmails, so sides with few losses may score higher.",
"завершён":"finished",
"завершено":"Finished",
"сторон":"Sides",
"стороны определены эвристически по совместным атакам":"Sides are determined heuristically from shared attacks",
"сгруппировано по киллмейлам текущего боя, не по долгосрочной статистике":"Grouped by killmails of the current fight, not long-term statistics",
"стороны сгруппированы по киллмейлам текущего боя — состав определён":"Sides are grouped by killmails of the current fight — composition is",
"корабелей в бою":"Ships in fight",
"корабли в бою":"Ships in fight",
"пилоты и корабли":"Pilots and ships",
"пилот":"Pilot",
"капиталы и интердикторы":"Capitals and interdictors",
"интердикторы":"Interdictors",
"капиталы":"Capitals",
"состав противника":"Enemy composition",
"порядок выбора целей":"Target priority",
"первые потери":"First losses",
"приоритетные роли":"Priority roles",
"пилоты на killmail":"Pilots on killmail",
"оружие":"Weapons",
"чем наносил урон":"Weapons used",
"тип урона: нет данных sde":"Damage type: no SDE data",
"подкрепления":"Reinforcements",
"выводы":"Conclusions",
"выводы:":"Conclusions:",
"состав:":"Composition:",
"оружие:":"Weapons:",
"первые потери:":"First losses:",
"факторы (оценка):":"Factors (estimate):",
"риск повторной встречи (оценка):":"Repeat encounter risk (estimate):",
"риск повторной встречи (оценка":"Repeat encounter risk (estimate",
"высокий":"high",
"средний":"medium",
"низкий":"low",
"проверка точности: ":"Accuracy check: ",
"прогноз: ":"forecast: ",
"факт: ":"actual: ",
"проверок пока нет: прогноз сверяется через 10 минут после записи.":"no checks yet: the forecast is verified 10 minutes after it is saved.",
"проверок пока нет: прогноз сверяется через 10 минут после записи":"No checks yet: the forecast is verified 10 minutes after it is saved",
"сейчас есть активный бой в этой системе.":"There is an active fight in this system now.",
"сейчас активного боя в этой системе нет.":"There is no active fight in this system now.",
"в отчёт попали только те, кто есть в killmail; логистика и поддержка часто не видны.":"Only pilots present in killmails are included; logistics and support are often not visible.",
"в отчёт попали только те, кто есть в killmail":"Only pilots present in killmails are included",
"логистика и поддержка часто не видны":"logistics and support are often not visible",
"скопировать брифинг":"Copy briefing",
"копировать eft":"Copy EFT",
"пик: ":"Peak: ",
"темп: ":"Rate: ",
"урон по ролям кораблей":"Damage by ship role",
"экспорт ▾":"Export ▾",
"сохранить ссылку на отчёт":"Save report link",
"ссылка на отчёт сохранена и скопирована":"Report link saved and copied",
"система не найдена":"system not found",
"укажите систему и интервал, затем сохраните отчёт":"Pick a system and interval, then save the report",
"доступный диапазон (utc):":"Available range (UTC):",
"секьюрити":"Security",
"отчёт создан":"Report created",
"короткая карта возможностей: что означают события и как работать с картой, лентой, фильтрами и battle report.":"a quick feature map: what events mean and how to use the map, feed, filters and battle report.",
"события":"Events",
"карточки":"Cards",
"карточки и battle report":"Cards and Battle report",
"фильтры и пресеты":"Filters and presets",
"как читать мини-отчёт":"how to read the mini-report",
"мини-отчёт по сторонам: стороны и корпорации сгруппированы по данным киллмейлов текущего боя.":"Side mini-report: sides and corporations are grouped by killmail data of the current fight.",
"мини-отчёт по сторонам: стороны и корпорации сгруппированы по данным киллмейлов текущего боя":"Side mini-report: sides and corporations are grouped by killmail data of the current fight",
"2+ общих атакующих и 2+ килла за 10 минут":"2+ shared attackers and 2+ kills in 10 minutes",
"кемп — 2+ общих атакующих и 2+ килла в одной системе за 10 минут":"Camp — 2+ shared attackers and 2+ kills in one system within 10 minutes",
"кемпы: 2+ общих атакующих и 2+ килла за 10 минут":"Camps: 2+ shared attackers and 2+ kills in 10 minutes",
"бой — от":"Fight — from",
"пилотов с общими киллами за":"pilots with shared kills over",
"пилотов за":"pilots over",
"потерь и":"losses and",
"потерь за":"losses for",
"потери за":"losses for",
"потери за 30 мин":"Losses in 30 min",
"потери за период":"Losses for period",
"за выбранный период потерь нет.":"No losses in the selected period.",
"за выбранный период потерь нет":"No losses in the selected period",
"анализ":"Analyze",
"24 ч":"24 h",
"6 ч":"6 h",
"30 мин":"30 min",
"7 дней":"7 days",
"8 условий":"8 conditions",
"меньше минуты":"less than a minute",
"минут":"minutes",
"мин назад":"min ago",
"ч назад":"h ago",
"с назад":"s ago",
"только что":"just now",
"мин":"min",
"млн":"M",
"млрд":"B",
"трлн":"T",
"тыс.":"k",
"тыс":"k",
"потерь":"losses",
"потери":"Losses",
"потеря":"Loss",
"потери — все погибшие корабли":"losses — all lost ships",
"пилота":"pilots",
"киллов":"kills",
"килла":"kills",
"килл":"kill",
"кораблей":"ships",
"корабля":"ships",
"первых потерь":"first losses",
"больше всего урона у":"Top damage:",
"больше всего урона у ":"Top damage: ",
"лучший по урону":"top damage",
"топ потерь:":"top losses:",
"топ потерь":"top losses",
"маршрут:":"route:",
"флот:":"fleet:",
"жертвы:":"victims:",
"идёт  ":"ongoing  ",
"удержание":"holding",
"пресетов":"presets",
"можно сохранить не больше":"You can save no more than",
"сохранён пресет «":"Preset saved “",
"применён пресет «":"Preset applied “",
"удалён пресет «":"Preset deleted “",
"в фильтре":"in filter",
"новый бой":"New fight",
"не удалось открыть battle report":"Could not open battle report",
"название отчёта?":"Report title?",
"заметки (необязательно):":"Notes (optional):",
"сформировано zames":"Generated by Zames",
"стороны боя не определены — показаны общие данные.":"Sides could not be determined — general data shown.",
"потери: ":"Losses: ",
"уничтожено: ":"Destroyed: ",
"пилоты: ":"Pilots: ",
"ущерб: ":"Damage: ",
"длительность: ":"Duration: ",
"атака":"Attack",
"без влияния":"No effect",
"бустеры":"Boosters",
"группировка":"Grouping",
"логистика":"Logistics",
"наблюдение":"Monitoring",
"нулевой":"Null",
"по времени":"By time",
"по пилотам":"By pilots",
"по ущербу":"By damage",
"причина найдена":"Root cause found",
"проверка":"Verification",
"такл":"Tackle",
"опасность":"Danger",
"за час":"in the last hour",
"все на zkillboard ↗":"All on zKillboard ↗",
"на zkillboard":"on zKillboard",
"и живут на сервере ограниченное время":"and stay on the server for a limited time",
"макс":"max",
"например corp":"e.g. Corp",
"например darkside":"e.g. DarkSide",
"только с капиталами":"Capitals only",
"последняя":"latest",
"в бою":"in fight",
"по вратам":"in gates",
"уничтожили":"destroyed",
"от 1 млрд":"from 1B",
"от 10 млрд":"from 10B",
"от 100 млн":"from 100M",
"от 100 млрд":"from 100B",
"невозможно":"impossible",
"ожидание":"waiting",
"атаке":"attack",
"бой без сторон":"Fight without sides",
"бой без стоимости":"Fight without value",
"бой без атакующих":"Fight without attackers",
"при потерях":"with losses",
"без потерь":"without losses",
"капсула":"capsule",
"нет киллов":"no kills",
"не удалось скопировать":"Could not copy",
"ошибка":"error",
"готовлю ссылку…":"Preparing link…",
"событий нет":"No events",
"высокая":"High",
"средняя":"Medium",
"низкая":"Low",
"открыть на zkillboard":"open on zKillboard",
"жертв нет":"no victims",
"пилоты не указаны":"pilots not specified",
"клик по стороне или кораблю — фильтр":"click a side or ship to filter",
"в одной системе":"in one system",
"горячий кемп":"hot camp",
"горячий":"hot",
"закрыть карточку":"Close card",
"новости":"News",
"патчноуты":"patch notes",
"сообщество":"community",
"после получения полного доступа":"after getting full access",
"ганги (скрыты":"Gangs (hidden",
"кемпы (скрыты":"Camps (hidden",
"крупных боёв":"large fights",
"крупных боя":"large fights",
"гангов":"gangs",
"кемпов":"camps",
"чаще гибнут":"most losses",
"лента на связи":"feed live",
"лента недоступна":"feed unavailable",
"завершённый бой":"Finished fight",
"завершённых боёв":"finished fights",
"завершённых боя":"finished fights",
"событие":"event",
"событий":"events",
"локация неизвестна":"Location unknown",
"в истории":"in history",
"выберите систему":"Select a system",
"пока нет данных по этой системе.":"No data for this system yet.",
"последние киллы обновляются автоматически":"Latest kills update automatically",
"проверяю последние киллы…":"Checking latest kills…",
"введите название пресета":"Enter preset name",
"сервер не отвечает.":"Server is not responding.",
"инцидент":"Incident",
"работы":"Maintenance",
"крупных":"large",
"аналитика":"Analytics",
"брифинга":"briefing",
"внешних":"external",
"готовлю":"preparing",
"доли":"shares",
"замечено":"seen",
"интерактивный":"interactive",
"исправлено":"fixed",
"истории":"history",
"карточках":"cards",
"карточке":"card",
"кемпа":"camp",
"колесом":"wheel",
"колонки":"columns",
"команды":"commands",
"копирование":"copying",
"кораблями":"ships",
"короткую":"short",
"корпораций":"corporations",
"кэше":"cache",
"локация":"location",
"меню":"menu",
"мобильная":"mobile",
"мыши":"mouse",
"наборов":"sets",
"настроек":"settings",
"недоступно":"unavailable",
"неизвестна":"unknown",
"обновление":"update",
"опасности":"danger",
"основан":"founded",
"периоды":"periods",
"поиске":"search",
"поиском":"search",
"полноэкранном":"fullscreen",
"потерях":"losses",
"появятся":"will appear",
"приложение":"app",
"проверяю":"checking",
"происходило":"happened",
"прыжках":"jumps",
"пуста":"empty",
"расстояние":"distance",
"расстояния":"distance",
"региона":"region",
"регионом":"region",
"свернуть":"collapse",
"сводку":"summary",
"сервисов":"services",
"состоянии":"status",
"сохраняемые":"saved",
"сохранённых":"saved",
"ссылки":"links",
"статистика":"Statistics",
"стоимости":"value",
"страница":"page",
"тихий":"quiet",
"уникальные":"unique",
"участниках":"participants",
"участников":"participants",
"ушло":"left",
"финальный":"final",
"флота":"fleet",
"чаще":"more often",
"элементу":"item",
"эффективности":"efficiency",
"вводить":"typing",
"флот":"Fleet",
"доли кораблей":"Ship shares",
"доли альянсов атакующих":"Attacker alliance shares",
"атакующих":"attackers",
"уведомления":"notifications",
"разрешены":"allowed",
"разрешить":"allow",
"панель":"panel",
"отзываю…":"revoking…",
"публичная ссылка отозвана":"public link revoked",
"не удалось отозвать ссылку":"could not revoke link",
"сначала откройте сохранённый отчёт":"open a saved report first",
"кемп — 2+ общих атакующих и 2+ килла в одной системе за 10 минут.":"camp — 2+ shared attackers and 2+ kills in one system in 10 minutes.",
"меняют карту и сводку. лента боёв всегда показывает все активные события.":"change the map and summary. The battle feed always shows all active events.",
"везде":"all",
"система, бой, альянс или корп":"system, fight, alliance or corp",
"только события, где участвовали капиталы: дредноуты, карьеры, fax, суперкарьеры, титаны, rorqual, лансеры и командные карьеры":"only events with capitals: dreadnoughts, carriers, FAX, supercarriers, titans, Rorqual, lancers and command carriers",
"пресеты сохраняют набор фильтров в браузере. клавиши:":"presets store a filter set in the browser. Keys:",
"если конец в будущем, отчёт обновляется автоматически.":"if the end time is in the future, the report updates automatically.",
"фильтры меняют карту и сводку, а лента показывает все видимые события. в режиме червоточин ганги и кемпы скрыты.":"filters change the map and summary, and the feed shows all visible events. Gangs and camps are hidden in wormhole mode.",
"приближайте карту кнопками или колесом мыши. перетаскивайте карту, чтобы перемещаться по ней.":"zoom the map with the buttons or the mouse wheel. Drag the map to move around it.",
"легенда объясняет обозначения. её можно свернуть кнопкой «скрыть»; в режиме червоточин ганги и кемпы не отображаются.":"the legend explains the symbols. You can collapse it with the «Hide» button; gangs and camps are not shown in wormhole mode.",
"«сейчас» показывает активные события, «история» — завершённые бои. карточка раскрывается в battle report, кнопки ведут на карту и zkillboard.":"«Now» shows active events, «History» shows finished fights. A card opens as a battle report, and the buttons go to the map and zKillboard.",
"клик по стороне или кораблю включает фильтр; повторный клик по тому же элементу снимает его. в карточке есть маршрут, ссылка на zkillboard, battle report и экспорт.":"click a side or a ship to apply the filter; click the same item again to clear it. A card has a route, a zKillboard link, a battle report and export.",
"рандом":"random",
"отчётов:":"reports:",
"хранение":"stored",
"дн.":"d",
"например: бой за jita":"e.g. Battle for Jita",
"конец в будущем — живой отчёт: данные обновляются автоматически до указанного времени.":"an end time in the future makes a live report: data updates automatically until that time.",
"отчёт можно изменить по времени или обновить после создания.":"you can edit the report time range or refresh it after creation.",
"в атаке:":"attacking:",
"в атаке":"attacking",
"атак.":"attackers",
"мини-отчёт по сторонам: стороны и корпорации сгруппированы по данным киллмейлов текущего боя; флаг «предположительно» означает эвристическую группировку. состав — корабли, замеченные в киллмейлах, а не полный ростер флота; потери — все погибшие корабли.":"side mini-report: sides and corporations are grouped by killmail data of the current fight; the «estimated» flag means heuristic grouping. Fleet = ships seen in killmails, not the full fleet roster; losses = all destroyed ships.",
"неофициальный фанатский проект.":"unofficial fan project.",
"данные zkillboard и ccp (esi, sde). неофициальный фанатский проект.":"data from zKillboard and CCP (ESI, SDE). Unofficial fan project.",
"вы ·":"you ·",
"в режиме":"in mode",
"активный бой в системе сейчас":"active fight in system now",
"последний килл в системе":"last kill in system",
"киллов в системе за 30 мин":"kills in system in 30 min",
"киллов у соседних систем за 15 мин":"kills in neighboring systems in 15 min",
"ганг или кемп в системе":"gang or camp in system",
"капиталы в составе боя":"capitals in battle",
"атакующих за 30 мин":"attackers in 30 min",
"кольцо — активный бой, его размер растёт с числом потерь. пятно — потери за период. линия со стрелками — путь ганга по вратам.":"a ring is an active fight; its size grows with the number of losses. A heat spot is losses for the period. A line with arrows is the gang route along stargates.",
"секьюрити: ≥0,45 — высокий, 0–0,45 — низкий, ≤0 — нулевой. клик по событию открывает карточку и выделяет его в ленте.":"security: ≥0.45 — high, 0–0.45 — low, ≤0 — null. Click an event to open its card and highlight it in the feed.",
"начните вводить название системы или региона в поиске карты. найденная система приближается, получает кольцо выбора и короткую пульсацию.":"start typing a system or region name in the map search. The found system is focused, gets a selection ring and a short pulse.",
"в режиме wormholes работает отдельный поиск: выберите систему, чтобы увидеть её таймлайн и последние киллы.":"in Wormholes mode a separate search works: select a system to see its timeline and latest kills.",
"— 2+ общих атакующих и 2+ килла за 10 минут.":"— 2+ common attackers and 2+ kills in 10 minutes.",
"карточка показывает тип, расстояние, эффективность или опасность, главные цифры. в battle report есть вкладки: участники, сводка, хронология, урон, состав, графики и брифинг fc.":"the card shows type, distance, efficiency or danger, and key numbers. The battle report has tabs: participants, summary, timeline, damage, composition, charts and FC briefing.",
"в участниках ники пилотов, названия кораблей, корпораций и альянсов ведут на zkillboard. иконки корпораций и логотипы альянсов тоже кликабельны.":"in participants, pilot names, ship, corporation and alliance names link to zKillboard. Corporation icons and alliance logos are clickable too.",
"тип, безопасность, «капиталы», радиус от точки отсчёта, пороги пилотов, потерь и isk, период, регион, альянс, корпорация и корабль.":"type, security, Capitals, radius from the origin, pilot, loss and ISK thresholds, period, region, alliance, corporation and ship.",
"пресеты сохраняют набор фильтров в браузере. клавиши: / — поиск, f — фильтры, t — тема, esc — закрыть.":"presets store a filter set in the browser. Keys: / — search, F — filters, T — theme, Esc — close.",
"в battle report доступны png и jpeg карточки отчёта, печать, html, csv, json и копирование ссылки или брифинга fc. экспорт рисуется локально в браузере, без внешних сервисов.":"in the battle report you can export PNG and JPEG report cards, print, HTML, CSV, JSON, and copy the link or FC briefing. Export is rendered locally in the browser without external services.",
"сводка, события, цены plex и large skill injector из esi, статус tranquility, ущерб за час, топ альянсов, новости eve online и ваша система.":"summary, events, PLEX and Large Skill Injector prices from ESI, Tranquility status, hourly damage, top alliances, EVE Online news and your system.",
"ничего не найдено. попробуйте «фильтр», «отчёт», «карта» или «уведомления».":"nothing found. Try «filter», «report», «map» or «notifications».",
"2.6 — установка с прогрессом и порядок в настройках":"2.6 — Progress install and tidier settings",
"установщик и обновление показывают прогресс-бар вместо длинного списка строк; подпись под лентой больше не перекрывается плавающей кнопкой «к карте»; тема оформления осталась только в шапке; в настройках появился выбор языка интерфейса и сброс списка отслеживаемых систем.":"the installer and update now show a progress bar instead of a long list of lines; the caption under the feed is no longer covered by the floating “Back to map” button; the theme switch lives only in the header; settings gained an interface-language picker and a way to reset the watch list.",
"2.5 — подробные карточки и карта":"2.5 — Richer cards and map",
"в карточках и на карте видны участники боя — альянсы и корпорации со ссылками на zkillboard; добавлены детали системы: секьюрити, регион, расстояние в прыжках и класс червоточины; к системе ведут прямые ссылки на zkillboard и dotlan; последние киллы системы открываются прямо из карточек боёв, как и из карточки на карте.":"cards and the map now show the fight's participants — alliances and corporations with zKillboard links; system details were added: security, region, jump distance and wormhole class; direct zKillboard and Dotlan links lead to the system; the system's latest kills can be opened right from fight cards, as from the map card.",
"2.4 — отзывчивые фильтры и порядок в шапке":"2.4 — Responsive filters and a tidy header",
"кнопки типа, секьюрити и сброса точки отсчёта в фильтре снова реагируют на нажатие; в разделе дополнительных условий видно, сколько условий включено; переключатель new eden / wormholes переехал к названию, а действия и иконки в шапке выстроены по смыслу.":"the Type, Security and origin-reset buttons in the filter respond to clicks again; the advanced section shows how many conditions are active; the New Eden / Wormholes switch moved next to the title, and the header actions and icons are ordered meaningfully.",
"2.3 — постоянный адрес страницы":"2.3 — Stable page address",
"работа с лентой, картой и фильтрами больше не переписывает адрес в браузере: ссылка остаётся той же; отдельный адрес получают только отчёты, открываемые в новой вкладке.":"working with the feed, map and filters no longer rewrites the browser address: the link stays the same; only reports opened in a new tab get their own address.",
"2.2 — доступность и наблюдаемость":"2.2 — Accessibility and observability",
"окно ввода пароля darkside управляется с клавиатуры — фокус остаётся внутри окна; в служебных метриках /metrics виден счётчик событий аудита.":"the DarkSide password prompt is keyboard operable — focus stays inside the window; the service /metrics endpoint now exposes an audit events counter.",
"2.1 — надёжность ленты и хранения":"2.1 — Feed and storage reliability",
"лента сама догоняет поток после сбоев и пропусков, карта продолжает обновляться; отчёты выдерживают перезапуск и перегрузку; состояние пишется на диск только при изменениях; версия и история изменений видны в справке.":"the feed catches up after failures and missed numbers and the map keeps updating; reports survive restarts and heavy load; state is written to disk only on changes; the version and changelog are shown in help.",
"2.0 — сохранённые отчёты, периоды и настройки":"2.0 — Saved reports, periods and settings",
"сохраняемые ссылки battle report, статистика за 6 ч / 24 ч / 7 дней, панель настроек, миникарта, поиск по справке, pwa-обновление и вебхуки алертов.":"saved battle report links, statistics for 6 h / 24 h / 7 days, settings panel, minimap, help search, PWA update and alert webhooks.",
"1.9 — поиск, battle report и экспорт":"1.9 — Search, battle report and export",
"подсветка найденной системы на карте и в режиме червоточин; кликабельные пилоты, корабли, корпорации и альянсы в battle report; экспорт png и jpeg; исправлено сохранение деталей киллов и урона в состоянии; справка в карточках.":"highlight of the found system on the map and in wormhole mode; clickable pilots, ships, corporations and alliances in battle report; PNG and JPEG export; fixed saving of kill details and damage in state; help in cards.",
"1.8 — пилоты в battle report и api":"1.8 — Pilots in battle report and API",
"пилоты с никами, иконками корпораций и кораблей; стороны рядом и в три колонки; имена пилотов через esi с fallback на id; дедупликация киллов, эндпоинты /api/help, /api/doctrines, /api/trends и финальный удар.":"pilots with names, corporation and ship icons; sides side by side in three columns; pilot names via ESI with fallback to ID; kill deduplication, /api/help, /api/doctrines, /api/trends endpoints and final blow.",
"1.7 — battle report и меню vds":"1.7 — Battle report and VDS menu",
"логотипы альянсов и корпораций, команды сторон с метриками потерь и нанесённого ущерба, кораблями в бою и полосами эффективности; меню sudo zames по разделам.":"alliance and corporation logos, side teams with loss and damage metrics, ships in battle and efficiency bars; sudo zames menu by sections.",
"1.6 — справка, капиталы и единые карточки":"1.6 — Help, capitals and unified cards",
"справка отдельным окном; фильтр «капиталы»; клик по стороне или кораблю включает фильтр; клик по системе на карте выделяет карточку.":"separate help window; Capitals filter; click a side or ship to apply the filter; click a system on the map to highlight its card.",
"1.5 — полный экран и бегущая строка":"1.5 — Fullscreen and news ticker",
"фильтр в полноэкранном режиме; цвета сторон и расстояния разведены с безопасностью; plex, large skill injector, изменение ущерба, рекорд и топ альянсов.":"filter in fullscreen mode; side and distance colors separated from security; PLEX, Large Skill Injector, damage change, record and top alliances.",
"1.4 — карточки флиткома":"1.4 — Fleet command cards",
"строка фк: расстояние в прыжках, эффективность сторон, опасность кемпа; клик по логотипу альянса ведёт на главную.":"FC row: jump distance, side efficiency, camp danger; click an alliance logo to go to the home page.",
"1.3 — кемпы и живые данные":"1.3 — Camps and live data",
"оценка опасности и горячий кемп; sse; статистика за период; фильтр по альянсу и корпорации; маршрут на карте; экспорт json и отчёта.":"danger estimate and hot camp; SSE; period statistics; alliance and corporation filter; route on the map; JSON and report export.",
"1.2 — червоточины и тур":"1.2 — Wormholes and tour",
"режим червоточин со своей картой и поиском; таймлайн потерь; легенда; интерактивный тур.":"wormhole mode with its own map and search; loss timeline; legend; interactive tour.",
"1.1 — основа":"1.1 — Foundation",
"карта боёв, лента, фильтры, история, кластеры, поиск-команды, горячие клавиши, тихий режим и мобильная лента.":"battle map, feed, filters, history, clusters, search commands, hotkeys, quiet mode and mobile feed.",
"обзор боя":"Battle overview",
"ключевые цифры":"Key numbers",
"ключевые моменты":"Key moments",
"доля ущерба сторон":"Damage share by side",
"урон по ролям":"Damage by role",
"доля ущерба":"Damage share",
"нанесено":"Dealt",
"потеряно":"Lost",
"первая потеря":"first loss",
"самая дорогая потеря":"most expensive loss",
"последняя потеря":"last loss",
"пик активности":"peak activity",
"всего киллов":"total kills",
"средний темп":"average rate",
"топ корпораций":"top corporations",
"топ альянсов":"top alliances",
"альянсы и корпорации":"alliances and corporations",
"капиталы в бою":"capitals in fight",
"средняя эффективность":"average efficiency",
"макс. урон":"max damage",
"потери по минутам":"kills per minute",
"стороны боя":"fight sides",
"сводка боя":"battle summary",
"пилоты в боях":"pilots in fights",
"ущерб в боях":"ISK in fights",
"капиталы в боях":"capitals in fights",
"горячие регионы":"hot regions",
"топ событий":"top events",
"закрыть сводку":"close summary",
"закрепить сводку":"pin summary",
"всего событий":"total events",
"за последний час":"in the last hour",
"к прошлому часу":"vs last hour",
"топ систем за период":"top systems for period",
"все регионы":"all regions",
"выберите регион":"select region",
"потери за 24 часа":"Losses in 24 hours",
"потери за 7 дней":"Losses in 7 days",
"потери за 6 часов":"Losses in 6 hours",
"живые данные":"live data",
"обновляется автоматически":"updates automatically",
"наведите на кнопку «сводка»":"hover the Summary button",
"последние события":"latest events",
"горячие системы":"hot systems",
"топ боёв":"top fights",
"топ гангов":"top gangs",
"топ кемпов":"top camps",
"без событий":"no events",
"нет активных событий":"no active events",
"ущерб за час":"damage in the last hour",
"рынок":"Market",
"средняя цена esi":"average ESI price",
"сервисы и группы":"Services and groups",
"прочее":"Other",
"следить":"Watch",
"не следить":"Unwatch",
"период":"Period",
"статистика потерь":"Loss statistics",
"статистика потерь доступна с полным доступом.":"Loss statistics are available with full access.",
"ввести пароль":"Enter password",
"сводка new eden":"New Eden summary",
"сейчас в new eden":"Now in New Eden",
"весь new eden":"All New Eden",
"вся карта":"Whole map",
"на всей карте":"on the whole map",
"в радиусе":"within",
"пр. от":"jumps from",
"вне карты":"off map",
"обновить":"refresh",
"обновить список":"refresh list",
"открыть карту":"open map",
"открыть ленту":"open feed",
"открыть отчёт":"open report",
"показать на карте":"show on map",
"показать в ленте":"show in feed",
"система":"System",
"системы":"systems",
"систем":"systems",
"регион":"Region",
"регионы":"Regions",
"пилоты":"Pilots",
"пилотов":"pilots",
"потеряно кораблей":"ships lost",
"потеряно isk":"ISK lost",
"нанесено isk":"ISK dealt",
"эффективность стороны":"side efficiency",
"ущерб стороны":"side losses",
"кораблей в бою":"ships in fight",
"кораблей потеряно":"ships lost",
"средний темп, килл/мин":"average rate, kills/min",
"пик киллов в минуту":"peak kills per minute",
"завершённые бои":"Finished fights",
"активные бои, ганги и кемпы":"Active fights, gangs and camps",
"потери по часам":"Losses by hour",
"топ потерь по кораблям":"Top ship losses",
"самые дорогие потери":"Most expensive losses",
"топ по урону":"Top damage",
"финальный удар (final blow)":"Final blow",
"финальный удар":"final blow",
"добил":"final blow on",
"уровень риска":"Risk level",
"это оценка по факторам, не вероятность.":"This is an estimate from factors, not a probability.",
"проверка точности":"Accuracy check",
"сбылось":"confirmed",
"сбылся":"confirmed",
"не сбылся":"missed",
"прогноз":"forecast",
"факт":"actual",
"сбылось 1 из":"Matched 1 of",
"оценка":"estimate",
"предположительно":"estimated",
"участники":"Participants",
"сводка":"Summary",
"хронология":"Timeline",
"урон":"Damage",
"состав":"Composition",
"графики":"Charts",
"брифинг fc":"FC briefing",
"назад":"ago",
"готово":"Done",
"далее":"Next",
"пропустить":"Skip",
"шаг":"Step",
"история версий":"Version history",
"версия":"Version",
"начать обучение":"Start tour",
"закрыть обучение":"Close tutorial",
"закрыть настройки":"Close settings",
"закрыть справку":"Close help",
"закрыть фильтры":"Close filters",
"закрыть фильтры карты":"Close map filters",
"открыть фильтры":"Open filters",
"открыть фильтры карты":"Open map filters",
"сбросить фильтры":"Reset filters",
"сбросить все фильтры":"Reset all filters",
"поиск системы":"Search system",
"поиск систем":"System search",
"поиск по справке":"Search help",
"поиск по справке: фильтры, отчёт, карта…":"Search help: filters, report, map…",
"пусто":"empty",
"ничего не найдено":"Nothing found",
"попробуйте":"try",
"например":"for example",
"любой":"any",
"любое":"any",
"все":"all",
"свои":"Mine",
"свой":"Custom",
"своих отчётов пока нет": "No custom reports yet",
"поиск по отчётам":"Search reports",
"название, система, заметки":"Title, system, notes",
"созданный отчёт сохраняется в разделе «отчёты» → «свои»":"The created report is saved in Reports → Mine.",

"всё":"all",
"тип":"Type",
"тип событий":"Event type",
"безопасность систем":"System security",
"любая безопасность":"Any security",
"дополнительные условия":"Advanced filters",
"что показывать":"What to show",
"период потерь":"Loss period",
"период статистики":"Stats period",
"мин. пилотов":"Min pilots",
"минимум пилотов":"Minimum pilots",
"мин. потерь":"Min losses",
"минимум потерь":"Minimum losses",
"мин. ущерб":"Min damage",
"минимальный ущерб":"Minimum damage",
"радиус":"Radius",
"точка отсчёта":"Origin",
"сбросить точку отсчёта":"Reset origin",
"отсчёт":"Origin",
"пресеты фильтров":"Filter presets",
"название пресета":"Preset name",
"название набора":"Set name",
"сохранить":"Save",
"удалить":"Delete",
"удалить пресет":"Delete preset",
"применить пресет":"Apply preset",
"фильтры не заданы":"No filters set",
"активен 1 фильтр":"1 filter active",
"фильтры карты":"Map filters",
"легенда":"Legend",
"показать":"Show",
"скрыть":"Hide",
"настройки":"Settings",
"справка":"Help",
"отчёт":"Report",
"отчёты":"Reports",
"карта":"Map",
"миникарта":"Minimap",
"приблизить":"Zoom in",
"отдалить":"Zoom out",
"сменить тему":"Change theme",
"сменить тему оформления":"Change color theme",
"темная":"Dark",
"светлая":"Light",
"очень тёмная":"Very dark",
"тема":"Theme",
"тема: светлая · нажмите, чтобы сменить":"Theme: light · click to change",
"тема: тёмная · нажмите, чтобы сменить":"Theme: dark · click to change",
"тема: очень тёмная · нажмите, чтобы сменить":"Theme: very dark · click to change",
"загрузка карты…":"Loading map…",
"загрузка battle report":"Loading battle report",
"загружаю данные…":"Loading data…",
"загружаю данные карты и ленты…":"Loading map and feed data…",
"загружаю данные ленты…":"Loading feed data…",
"загружаю данные ленты":"Loading feed data",
"загружаю статус eve online…":"Loading EVE Online status…",
"подключение":"Connecting",
"нет связи":"Offline",
"нет связи · кэш":"Offline · cache",
"нет связи с сервером":"No connection to server",
"лента боёв":"Battle feed",
"лента активна":"Feed is live",
"лента молчит":"Feed is quiet",
"лента zkillboard активна":"zKillboard feed is live",
"пока тихо":"Quiet for now",
"пока тихо — гангов нет":"Quiet for now — no gangs",
"пока тихо — крупных боёв нет":"Quiet for now — no large fights",
"пока тихо — крупных боёв, гангов и кемпов нет":"Quiet for now — no large fights, gangs or camps",
"сохранённые данные":"Cached data",
"обновлено —":"updated —",
"обновлено — ":"updated — ",
"загрузка…":"loading…",
"сеть недоступна":"Network unavailable",
"повторить":"Retry",
"повторю запрос автоматически":"Will retry automatically",
"ошибка сети":"network error",
"ошибка api":"API error",
"нет доступа":"No access",
"доступ закрыт":"Access restricted",
"базовый доступ":"basic access",
"полный доступ":"Full access",
"полный доступ получен":"Full access granted",
"неверный пароль":"Wrong password",
"войти через eve":"Sign in with EVE",
"выйти":"Log out",
"пароль darkside":"DarkSide password",
"вход через eve":"EVE sign-in",
"внешний вид, уведомления и локальные данные":"Appearance, notifications and local data",
"панель управления":"Control panel",
"версия приложения":"App version",
"движение и анимации":"Motion and animations",
"меньше анимации":"Less motion",
"меньше анимации: включено":"Less motion: on",
"меньше анимации: выключено":"Less motion: off",
"уведомления о боях в отслеживаемых системах":"Notifications for fights in watched systems",
"разрешить уведомления":"Allow notifications",
"уведомления разрешены":"Notifications allowed",
"уведомления не разрешены":"Notifications not allowed",
"уведомления недоступны в этом браузере":"Notifications are not available in this browser",
"не удалось запросить уведомления":"Could not request notifications",
"очистить кэш":"Clear cache",
"локальный кэш очищен":"Local cache cleared",
"локальный кэш ленты и карты":"Local feed and map cache",
"язык интерфейса":"Interface language",
"отслеживаемые системы":"Watched systems",
"сбросить":"Reset",
"нет систем":"No systems",
"список отслеживаемых систем очищен":"Watch list cleared",
"настройки хранятся в этом браузере. тема оформления переключается кнопкой в шапке. сохранённые battle report доступны по ссылке /r/<id> и живут на сервере ограниченное время.":"Settings are stored in this browser. The color theme is switched with the button in the header. Saved battle reports are available by link /r/<id> and stay on the server for a limited time.",
"фильтров:":"Filters:",
"активно фильтров:":"Active filters:",
"сторон:":"Sides:",
"всего потерь:":"Total losses:",
"всего потерь":"Total losses",
"всего":"Total",
"ущерб":"Damage",
"уничтожено":"Destroyed",
"длительность":"Duration",
"система:":"System:",
"начало:":"Start:",
"конец:":"End:",
"создано:":"Created:",
"начало":"Start",
"конец":"End",
"описание боя":"Battle description",
"факты":"Quick facts",
"закрыть":"Close",
"все сохранённые отчёты":"all saved reports",
"сохранённые отчёты":"saved reports",
"все созданные ранее battle report":"all previously created battle reports",
"изменить время":"edit time",
"создать отчёт":"create report",
"создано":"created",
"живой":"live",
"ссылка":"link",
"заметки":"notes",
"необязательно":"optional",
"отмена":"cancel",
"отчёт обновлён":"report updated",
"не удалось обновить отчёт":"could not update the report",
"отчёт не сохранён":"report is not saved",
"неверный формат времени":"invalid time format",
"отчёт не найден":"report not found",
"сохранённых отчётов пока нет.":"no saved reports yet.",
"загружаю…":"loading…",
"открываю отчёт…":"opening report…",
"создаю отчёт…":"creating report…",
"не удалось создать отчёт":"could not create report",
"ошибка создания отчёта":"report creation error",
"неверные данные отчёта":"invalid report data",
"укажите начало и конец интервала":"set start and end time",
"конец должен быть позже начала":"end must be later than start",
"за этот интервал киллов нет":"no kills in this interval",
"не удалось собрать отчёт":"could not build the report",
"нужен полный доступ":"full access required",
"не удалось загрузить отчёты":"could not load reports",
"сохранить ссылку":"Save link",
"поделиться":"Share",
"отозвать ссылку":"revoke link",
"ссылка сохранена":"Link saved",
"экспорт":"Export",
"печать":"Print",
"копировать ссылку":"Copy link",
"копировать отчёт":"Copy report",
"скопировано":"Copied",
"не удалось":"Failed",
"ссылка скопирована":"Link copied",
"отчёт скопирован в буфер":"Report copied to clipboard",
"выход":"exit",
"строка":"ticker",
"пауза":"Pause",
"повтор":"repeat",
"сброс":"Reset",
"запустить повтор":"Start replay",
"ход повтора боя":"Battle replay timeline",
"таблица данных":"Data table",
"точек меньше 5 — показана таблица":"Fewer than 5 points — table shown",
"точка":"Point",
"минута":"Minute",
"время":"Time",
"роль":"Role",
"роли":"Roles",
"пилоты без урона":"Pilots without damage",
"пилоты по нанесённому урону":"Pilots by damage dealt",
"типы кораблей по урону":"Ship types by damage",
"пилоты, замеченные к каждой минуте":"Pilots seen by each minute",
"пилоты, замеченные к каждой минуте — это не число пилотов на гриде":"Pilots seen by each minute is not the number of pilots on grid.",
"каденция киллов во времени":"Kill cadence over time",
"киллы по времени":"Kills over time",
"пик":"Peak",
"темп":"Rate",
"килл/мин":"kills/min",
"весь список":"Whole list",
"новых событий":"New events",
"новая жертва":"New victim",
"неизвестно":"Unknown",
"нет данных":"No data",
"нет данных sde":"No SDE data",
"сторона":"Side",
"стороны":"Sides",
"пилоты в событиях":"pilots in events",
"ущерб в событиях":"ISK in events",
"капиталы в событиях":"capitals in events",
"изменение":"Change",
"больше всех теряют:":"Top losses:",
"регион статистики":"Stats region",
"запрещены":"blocked",
"потерян":"lost",
"обновляется":"live",
"обновлено":"updated",
"сохранённых наборов пока нет.":"No saved sets yet.",
"darkside скрыт":"DarkSide hidden",
"найдено":"found",
"всего найдено":"total found",
/*EN_DICT*/
};
var EN_UNITS={ч:'h',с:'s',мин:'min',м:'m'};
var EN_EXACT={'нет':'no','да':'yes'};
var EN_PATTERNS=[
  [/(\d+)\s*потер(?:я|и|ь) на /g,(m,n)=>`${n} ${+n===1?'loss':'losses'} worth `],
  [/(^|\s)в (\d{2}:\d{2})/g,'$1at $2'],
  [/Бой — от (\d+) потерь и (\d+) пилотов за (\d+) минут\./g,'Fight — from $1 losses and $2 pilots in $3 minutes.'],
  [/Ганг — (\d+)–(\d+) пилотов с общими киллами за (\d+) минут\./g,'Gang — $1–$2 pilots with shared kills in $3 minutes.'],
  [/—\s*от (\d+) потерь и (\d+) пилотов за (\d+) мин(?:ут[ауы]?)?\./g,'— from $1 losses and $2 pilots in $3 min.'],
  [/—\s*(\d+)–(\d+) пилотов с общими киллами за (\d+) мин(?:ут[ауы]?)?\./g,'— $1–$2 pilots with shared kills in $3 min.'],
  [/Сбылось (\d+) из (\d+)\./g,'Matched $1 of $2.'],
  [/Проверка точности: Проверок пока нет: прогноз сверяется через 10 минут после записи\./g,'Accuracy check: no checks yet: the forecast is verified 10 minutes after it is saved.'],
  [/Проверка точности: (.+)$/g,'Accuracy check: $1'],
  [/за (\d+) мин(?:ут[ауы]?)?(?![А-Яа-яЁё])/g,'in $1 min'],[/за (\d+) ч(?:ас(?:а|ов)?)?(?![А-Яа-яЁё])/g,'in $1 h'],[/за (\d+) с(?:екунд[аы]?)?(?![А-Яа-яЁё])/g,'in $1 s'],
  [/за (\d+) (?:день|дня|дней)/g,'in $1 days'],
  [/(\d+)\s*мин(?:ут[ауы]?)?\s*назад/g,'$1 min ago'],[/(\d+)\s*ч(?:ас(?:а|ов)?)?\s*назад/g,'$1 h ago'],[/(\d+)\s*с(?:екунд[аы]?)?\s*назад/g,'$1 s ago'],
  [/(\d+)\s*(?:день|дня|дней)\s*назад/g,'$1 days ago'],
  [/(\d+)\s*килл(?:а|ов)?(?![А-Яа-яЁё])/g,(m,n)=>`${n} ${+n===1?'kill':'kills'}`],
  [/(\d+)\s*пилот(?:а|ов)?(?![А-Яа-яЁё])/g,(m,n)=>`${n} ${+n===1?'pilot':'pilots'}`],
  [/(\d+)\s*потер(?:я|и|ь)(?![А-Яа-яЁё])/g,(m,n)=>`${n} ${+n===1?'loss':'losses'}`],
  [/(\d+)\s*корабл(?:ь|я|ей)(?![А-Яа-яЁё])/g,(m,n)=>`${n} ${+n===1?'ship':'ships'}`],
  [/(\d+)\s*сторон(?:а|ы)?(?![А-Яа-яЁё])/g,(m,n)=>`${n} ${+n===1?'side':'sides'}`],
  [/(\d+)\s*кемп(?:а|ов)?(?![А-Яа-яЁё])/g,(m,n)=>`${n} ${+n===1?'camp':'camps'}`],
  [/(\d+)\s*ганг(?:а|ов)?(?![А-Яа-яЁё])/g,(m,n)=>`${n} ${+n===1?'gang':'gangs'}`],
  [/(\d+)\s*бо(?:й|я|ёв)(?![А-Яа-яЁё])/g,(m,n)=>`${n} ${+n===1?'fight':'fights'}`],
  [/(\d+)\s*систем(?:а|ы)?(?![А-Яа-яЁё])/g,(m,n)=>`${n} ${+n===1?'system':'systems'}`],
  [/(\d+)\s*корпорац(?:ия|ии|ий)(?![А-Яа-яЁё])/g,(m,n)=>`${n} ${+n===1?'corporation':'corporations'}`],
  [/(\d+)\s*альянс(?:а|ов)?(?![А-Яа-яЁё])/g,(m,n)=>`${n} ${+n===1?'alliance':'alliances'}`],
  [/(\d+)\s*прыж(?:ок|ка|ков)(?![А-Яа-яЁё])/g,(m,n)=>`${n} ${+n===1?'jump':'jumps'}`],
  [/(\d+)\s*минут(?:а|ы)?(?![А-Яа-яЁё])/g,(m,n)=>`${n} ${+n===1?'minute':'minutes'}`],
  [/(\d+)\s*час(?:а|ов)?(?![А-Яа-яЁё])/g,(m,n)=>`${n} ${+n===1?'hour':'hours'}`],
  [/(\d+)\s*дн(?:я|ей|\.)(?![А-Яа-яЁё])/g,(m,n)=>`${n} days`],
  [/(\d+)\s*из\s+(\d+)/g,'$1 of $2'],
  [/(\d+)% к прошлому часу/g,'$1% vs last hour'],
  [/Фильтров: (\d+)/g,'Filters: $1'],[/Активно фильтров: (\d+)/g,'Active filters: $1'],
  [/Сторон: (\d+)/g,'Sides: $1'],[/не дальше (\d+)/g,'within $1'],
  [/(\d+)\s*атак\./g,'$1 attackers'],[/(\d+)\s*атакующих за (\d+)\s*мин/g,'$1 attackers in $2 min'],
  [/(\d+)\s*ч(?![А-Яа-яЁё])/g,'$1 h'],[/(\d+)\s*мин(?:ут[ауы]?)?(?![А-Яа-яЁё])/g,'$1 min'],
  [/≤ (\d+) пр\. от/g,'≤ $1 jumps from'],
  [/в радиусе (\d+) прыж\S* от/g,'within $1 jumps of'],
  [/Потери за (\d+) ч(?![А-Яа-яЁё])/g,'Losses in $1 hours'],
  [/Потери за 7 дней/g,'Losses in 7 days'],
  [/Отчётов: (\d+) · хранение (\d+) дн\./g,'Reports: $1 · stored $2 d'],[/Отчётов: (\d+) из (\d+) · хранение (\d+) дн\./g,'Reports: $1 of $2 · stored $3 d'],[/Хранение (\d+) дн\./g,'Stored $1 d'],
  [/Интервал старше доступного диапазона \((\d+) ч\)\. Доступно с ([0-9T:\-Z]+) по ([0-9T:\-Z]+)/g,'Interval is older than the available range ($1 h). Available from $2 to $3'],
  [/Открыть (.+) на zKillboard/g,'Open $1 on zKillboard']
];
var EN_LOWER={},EN_RE=null;
for(const k of Object.keys(EN_TEXT)) EN_LOWER[k.toLowerCase()]=EN_TEXT[k];
var EN_KEYS=Object.keys(EN_TEXT).sort((a,b)=>b.length-a.length).map(k=>k.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g,'\\$&'));
var RU_LETTER=/[А-Яа-яЁё]/;
function adaptCase(src,val){if(src[0]&&src[0]===src[0].toUpperCase()&&src[0]!==src[0].toLowerCase()&&val[0]&&val[0]===val[0].toLowerCase()) return val[0].toUpperCase()+val.slice(1);return val}
function trEn(text){
  if(uiLang!=='en'||typeof text!=='string'||!RU_LETTER.test(text)) return text;
  const m=text.match(/^(\s*)([\s\S]*?)(\s*)$/),lead=m[1],core=m[2],trail=m[3];
  if(!core) return text;
  const lc=core.toLowerCase();
  if(EN_LOWER[lc]!==undefined) return lead+adaptCase(core,EN_LOWER[lc])+trail;
  if(EN_EXACT[lc]!==undefined) return lead+adaptCase(core,EN_EXACT[lc])+trail;
  if(EN_UNITS[lc]!==undefined) return lead+adaptCase(core,EN_UNITS[lc])+trail;
  let out=core;
  for(const p of EN_PATTERNS){p[0].lastIndex=0;out=out.replace(p[0],p[1])}
  if(!EN_RE) EN_RE=new RegExp('(?<![А-Яа-яЁёA-Za-z])('+EN_KEYS.join('|')+')(?![А-Яа-яЁёA-Za-z])','gi');
  EN_RE.lastIndex=0;
  out=out.replace(EN_RE,m0=>{const v=EN_LOWER[m0.toLowerCase()];return v===undefined?m0:adaptCase(m0,v)});
  return lead+out+trail;
}
var i18nObserver=null,i18nNodes=new Set(),i18nAttrEls=new Set(),RU_DOC_TITLE=document.title;
function i18nSkip(el){return !!(el&&el.closest&&el.closest('script,style,textarea,code,pre,[data-no-i18n]'))}
function i18nText(node){
  if(node.nodeType!==3||i18nSkip(node.parentNode)) return;
  if(node.__sealed&&node.nodeValue===node.__tr) return;
  if(uiLang!=='en'){if(node.__ru!==undefined&&node.nodeValue!==node.__ru){node.__tr=node.nodeValue;node.nodeValue=node.__ru}return}
  const raw=node.nodeValue;
  if(node.__tr!==undefined&&raw===node.__tr) return;
  node.__ru=raw;
  const out=trEn(raw);
  if(out!==raw){node.__sealed=true;node.nodeValue=out;node.__tr=out}else delete node.__tr;
  i18nNodes.add(node);
}
function i18nAttr(el,attr){
  if(i18nSkip(el)) return;
  const cur=el.getAttribute(attr);if(cur==null) return;
  if(el.__trAttr&&el.__trAttr[attr]===cur) return;
  if(el.__ruAttr&&el.__ruAttr[attr]!==undefined&&el.__trAttr&&el.__trAttr[attr]===cur){}
  if(!el.__ruAttr||el.__ruAttr[attr]===undefined) (el.__ruAttr=el.__ruAttr||{})[attr]=cur;
  const orig=el.__ruAttr[attr];
  if(uiLang!=='en'){if(cur!==orig) el.setAttribute(attr,orig);return}
  const out=trEn(orig);
  if(out!==orig){el.setAttribute(attr,out);(el.__trAttr=el.__trAttr||{})[attr]=out}else if(el.__trAttr) delete el.__trAttr[attr];
  i18nAttrEls.add(el);
}
var I18N_ATTRS=['title','aria-label','placeholder','alt'];
function i18nElement(el){
  if(i18nSkip(el)) return false;
  for(const a of I18N_ATTRS) i18nAttr(el,a);
  return true;
}
function i18nWalk(root){
  if(!root) return;
  if(root.nodeType===3){i18nText(root);return}
  if(root.nodeType!==1&&root.nodeType!==9&&root.nodeType!==11) return;
  if(root.nodeType===1){if(!i18nElement(root)) return}
  const w=document.createTreeWalker(root,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT,{acceptNode(n){if(n.nodeType===1&&(n.tagName==='SCRIPT'||n.tagName==='STYLE'||n.tagName==='TEXTAREA'||i18nSkip(n))) return NodeFilter.FILTER_REJECT;return NodeFilter.FILTER_ACCEPT}});
  while(w.nextNode()){const n=w.currentNode;if(n.nodeType===3) i18nText(n);else i18nElement(n)}
}
function startI18nObserver(){
  if(i18nObserver||!document.body||!window.MutationObserver) return;
  i18nObserver=new MutationObserver(muts=>{
    for(const m of muts){
      if(m.type==='childList'){for(const n of m.addedNodes) i18nWalk(n)}
      else if(m.type==='characterData') i18nText(m.target);
      else if(m.type==='attributes') i18nAttr(m.target,m.attributeName);
    }
  });
  i18nObserver.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:I18N_ATTRS});
}
function applyLang(){
  document.documentElement.lang=uiLang;
  const btn=$('langToggle');if(btn) btn.textContent=t('lang');
  const s=$('whSearch');if(s) s.placeholder=t('search');
  const hp=$('hotspotPanel');if(hp&&hp.querySelector('b')) hp.querySelector('b').textContent=t('hotspots');
  [['data-i18n','textContent'],['data-i18n-title','title'],['data-i18n-placeholder','placeholder']].forEach(([a,p])=>{document.querySelectorAll('['+a+']').forEach(el=>{const k=el.getAttribute(a);const v=t(k);if(v&&v!==k) el[p]=v})});
  if(uiLang==='en'){
    i18nWalk(document.body);
    document.title=trEn(RU_DOC_TITLE);
  }else{
    for(const n of i18nNodes){if(n.isConnected&&n.__ru!==undefined&&n.nodeValue!==n.__ru) n.nodeValue=n.__ru}
    for(const el of i18nAttrEls){if(el.__ruAttr) for(const a of Object.keys(el.__ruAttr)){if(el.getAttribute(a)!==el.__ruAttr[a]) el.setAttribute(a,el.__ruAttr[a])}}
    document.title=RU_DOC_TITLE;
  }
  startI18nObserver();
  try{if($('themeBtn')) syncThemeBtn(document.documentElement.dataset.theme||'dark')}catch(e){}
  localStorage.setItem('zames-lang',uiLang);
}
function toggleLang(){uiLang=uiLang==='ru'?'en':'ru';applyLang()}
let watchedSystems=new Set();
try{watchedSystems=new Set(JSON.parse(localStorage.getItem('zames-watch')||'[]'))}catch(e){watchedSystems=new Set()}
const notifiedFights=new Set();
function saveWatched(){try{localStorage.setItem('zames-watch',JSON.stringify([...watchedSystems]))}catch(e){}}
function toggleWatchSystem(id){
  id=+id;if(!id) return;
  if(watchedSystems.has(id)) watchedSystems.delete(id); else watchedSystems.add(id);
  saveWatched();
  if(watchedSystems.has(id)&&'Notification' in window&&Notification.permission==='default') Notification.requestPermission();
  panel();
}
function notifyWatchedFights(){
  if(!('Notification' in window)||Notification.permission!=='granted') return;
  for(const o of (st.active||[])){
    const sid=+o.system_id;if(!watchedSystems.has(sid)) continue;
    const key=sid+':'+(+o.minutes||0);
    if(notifiedFights.has(key)) continue;
    notifiedFights.add(key);
    try{new Notification(trEn('Новый бой: '+ (info(sid).name||sid)),{body:trEn((+o.pilots||0)+' пилотов · '+(+o.kills||0)+' потерь · '+isk(+o.isk||0)+' ISK')})}catch(e){}
  }
}
let kind='all',secSet=new Set(),darkExcluded=true;
const adv={pilots:0,kills:0,isk:0,region:'',ally:'',corp:'',heat:30,ship:'',capital:false};
let capitalSet=new Set();
function syncCapitals(){if(st&&Array.isArray(st.capitals)&&st.capitals.length) capitalSet=new Set(st.capitals.map(Number))}
function capitalInfo(o){
  const out=new Map();if(!capitalSet.size) return out;
  const sh=(o&&o.ships)||{},lists=[sh.lost,sh.used];
  for(const side of sh.battle_sides||[]) lists.push(side.ships_lost,side.ships_used);
  for(const list of lists) for(const t of list||[]){
    const id=+((t&&t.id)||0);if(!capitalSet.has(id)) continue;
    const n=+((t&&t.n)||1),prev=out.get(id);
    if(!prev||n>prev.n) out.set(id,{n,name:String((t&&t.name)||((st.names&&st.names[id])||id))});
  }
  return out;
}
function eventCapCount(o){let n=0;for(const v of capitalInfo(o).values()) n+=v.n;return n}
let showCamps=true;
let showHeat=true,showLabels=true,showMinimap=true;
try{showHeat=localStorage.getItem('zames-heat')!=='0';showLabels=localStorage.getItem('zames-labels')!=='0';showMinimap=localStorage.getItem('zames-minimap')!=='0'}catch(e){}
let meta=null,helpQuery='',statsHours=6,feedLimit=12,newEventsCount=0,mapBounds={minX:0,maxX:1000,minY:0,maxY:1000},savedReportLoaded=false,savedReportKind=null;
let routeTo=null,hoverCluster=null,statsData=null,statsKey='',statsBusy=false,edenStatsRegion='',edenPinned=false,edenHideT=null;
let hoverGang=null,savedReportShared=false,lastSharedReportId=null,savedReportManual=null,savedReportLive=false,savedReportUpdated=0,brLiveTimer=null;
const CLUSTER_ZOOM=1.15;
const THEME_NAMES={light:'светлая',dark:'тёмная',deep:'очень тёмная'};
const HEAT_MIN=[15,30,60,180,360];
function periodShort(m){m=+m||30;return m<60?`${m} мин`:`${m/60} ч`}
function heatList(){const key=String(adv.heat||30),raw=st.heat_by?(Array.isArray(st.heat_by[key])?st.heat_by[key]:[]):((adv.heat||30)===30?(st.heat||[]):[]);if(!darkExcluded) return raw;return raw.map(h=>[h[0],Math.max(0,(+h[1]||0)-(+h[3]||0)),h[2],h[3]]).filter(h=>h[1]>0)}
let seenCards=new Set(),themeFadeT=null,expandedKey=null,reportTab='fleet',popFocusReturn=null;
let brPageEvent=null;
let origin=null,radius=0,dist=null,selected=null,hover=null,flashId=null,flashUntil=0;
let mapPopId=null,mapPopAt=null,pendingShare=false,pendingShareTimer=null,pendingShareTries=0;
let meFlew=false,pendingFly=null,fitted=false;
let C={},blobHot=null,blobGang=null;
let sugList=[],sugIdx=0,authKey='';
const POLL_MS=15000,MAP_RETRY_MS=5000,CACHE_KEY='zames-feed-cache-v1',CACHE_MAX_AGE=6*60*60*1000;
let loadTimer=null,loadBusy=false,retryAt=0,lastOkAt=0;
let mapTimer=null,mapBusy=false,mapError=false,mapRetryAt=0;
let urlRestored=false;

const params=new URLSearchParams(location.search);
const loginFlag=params.get('login');
const wormholeMode=location.pathname.replace(/\/+$/,'')==='/wormhole'||params.get('mode')==='wormhole';
const initialParams={o:params.get('o'),r:params.get('r'),s:params.get('s'),k:params.get('k'),sec:params.get('sec'),mp:params.get('mp'),mk:params.get('mk'),mi:params.get('mi'),rg:params.get('rg'),al:params.get('al'),hr:params.get('hr'),nd:params.get('nd'),sh:params.get('sh'),cp:params.get('cp'),cr:params.get('cr'),cap:params.get('cap'),share:params.get('share'),br:params.get('br'),fd:params.get('fd'),hp:params.get('hp')};
const savedReportMatch=location.pathname.match(/^\/r\/([A-Za-z0-9_-]{6,32})\/?$/);
const savedReportId=savedReportMatch?savedReportMatch[1]:null;
// ?br=1 — приложение открыто как отдельная страница battle report в новой вкладке.
const brMode=!!savedReportId||(initialParams.br==='1'&&/^\d+$/.test(String(initialParams.s||'')));
if(brMode) document.title='Battle report';

function info(id){
  const k=+id,s=sys.get(k);
  if(s) return s;
  const n=st.names&&st.names[id];
  if(n&&typeof n==='object') return {id:k,name:n.name||String(k),sec:n.sec??null,region:n.region||''};
  if(typeof n==='string') return {id:k,name:n,sec:null,region:''};
  return {id:k,name:String(k),sec:null,region:''};
}
function secText(s){return s==null||Number.isNaN(s)?'—':Number(s).toFixed(1)}
function secClass(s){if(s==null||Number.isNaN(s))return 'null';return s>=.45?'high':s>0?'low':'null'}
function isk(v){v=+v||0;if(v===0)return '0';if(v>=1e12)return (v/1e12).toFixed(2)+' трлн';if(v>=1e9)return (v/1e9).toFixed(1)+' млрд';if(v>=1e6)return Math.round(v/1e6)+' млн';return Math.round(v/1e3)+' тыс.'}
function allies(list){return (list||[]).map(a=>esc(typeof a==='string'?a:(a&&a.name)||'…')).join(', ')}
function rawAllies(list){return (list||[]).map(a=>typeof a==='string'?a:(a&&a.name)||'…').join(', ')}
function allianceLinks(list){
  return (list||[]).map(a=>{
    const name=esc(typeof a==='string'?a:(a&&a.name)||'…');
    const id=+((a&&a.id)||0);
    return Number.isFinite(id)&&id>0?`<a href="https://zkillboard.com/alliance/${id}/" target="_blank" rel="noopener noreferrer" title="Открыть альянс ${name} на zKillboard">${name}</a>`:name;
  }).join(', ');
}
function topShipText(list,max){
  const arr=(list||[]).map(t=>({name:String((t&&t.name)||'?'),n:+((t&&t.n)||0)})).filter(t=>Number.isFinite(t.n)&&t.n>0).sort((a,b)=>b.n-a.n);
  return arr.slice(0,max||2).map(t=>`${t.name} ×${t.n}`).join(', ');
}
function lastBarsSum(bars,count,offset){
  bars=bars||[];
  const end=Math.max(0,bars.length-(offset||0)),start=Math.max(0,end-(count||0));
  let n=0;
  for(let i=start;i<end;i++) n+=+bars[i]||0;
  return n;
}
function durText(m){
  m=Math.max(0,Math.round(+m||0));
  if(m<1) return 'меньше минуты';
  if(m<60) return `${m} ${plural(m,'минута','минуты','минут')}`;
  const h=Math.floor(m/60),mm=m%60;
  return `${h} ч${mm?' '+mm+' мин':''}`;
}
function relAgo(sec){
  sec=Math.max(0,Math.floor(+sec||0));
  if(sec<60) return 'только что';
  const m=Math.floor(sec/60);if(m<60) return `${m} ${plural(m,'минута','минуты','минут')} назад`;
  const h=Math.floor(m/60);if(h<24) return `${h} ${plural(h,'час','часа','часов')} назад`;
  const d=Math.floor(h/24);return `${d} ${plural(d,'день','дня','дней')} назад`;
}
function routeText(trail){
  const ids=(trail||[]).map(x=>+x).filter(id=>Number.isFinite(id)&&id>0);
  if(ids.length<2) return '';
  const names=ids.map(id=>info(id).name||String(id));
  return names.length<=5?names.join(' → '):names.slice(0,5).join(' → ')+' → …';
}
function routeChain(trail){
  const ids=(trail||[]).map(x=>+x).filter(id=>Number.isFinite(id)&&id>0);
  if(ids.length<2) return '';
  return ids.map(id=>{
    const name=esc(info(id).name||String(id));
    return `<a href="${zkUrl(id)}" target="_blank" rel="noopener noreferrer" title="Открыть ${name} на zKillboard">${name}</a>`;
  }).join('<span class="route-arrow" aria-hidden="true">→</span>');
}
function filterActive(){return !!(origin&&radius>0&&dist)}
function inRadius(id){if(!filterActive())return true;const d=dist.get(+id);return d!=null&&d<=radius}
function ok(id){
  const s=info(id);
  if(wormholeMode && !isWhSystem(id)) return false;
  if(secSet.size&&!secSet.has(secClass(s.sec))) return false;
  if(adv.region&&(s.region||'')!==adv.region) return false;
  return inRadius(id);
}
function eventAlliances(o){
  const out=[...(o.alliances||[]),...(o.alliances_all||[])];
  for(const s of ((o.ships||{}).battle_sides||[])) out.push(...(s.alliances||[]));
  return out;
}
function eventCorps(o){
  const out=[...(o.corps||[])];
  for(const s of ((o.ships||{}).battle_sides||[])) out.push(...(s.corps||[]));
  return out;
}
function eventOk(o){
  if(wormholeMode && eventKind(o)!=='f') return false;
  if(eventKind(o)==='c'&&!showCamps) return false;
  if(darkExcluded&&o.dark) return false;
  if(o.pilots<adv.pilots||o.kills<adv.kills) return false;
  if(adv.isk&&(o.isk||0)<adv.isk) return false;
  if(adv.capital&&eventCapCount(o)===0) return false;
  if(adv.ally){
    const q=adv.ally.trim().toLowerCase();
    if(q&&!eventAlliances(o).some(a=>String((a&&a.name)||'').toLowerCase().includes(q))) return false;
  }
  if(adv.corp){
    const q=adv.corp.trim().toLowerCase();
    if(q&&!eventCorps(o).some(c=>String((c&&c.name)||'').toLowerCase().includes(q))) return false;
  }
  if(adv.ship){
    const q=adv.ship.trim().toLowerCase(),sh=o.ships||{};
    const lists=[sh.lost,sh.used];
    for(const side of sh.battle_sides||[]) lists.push(side.ships_lost,side.ships_used);
    if(!lists.some(list=>(list||[]).some(t=>String((t&&t.name)||'').toLowerCase()===q))) return false;
  }
  return ok(o.system_id);
}
function activeFilterCount(){
  let n=0;
  if(!darkExcluded) n++;
  if(kind!=='all') n++;
  n+=secSet.size;
  if(origin&&radius>0) n++;
  if(adv.pilots>0) n++;
  if(adv.kills>0) n++;
  if(adv.isk>0) n++;
  if(adv.region) n++;
  if(adv.ally.trim()) n++;
  if(adv.corp.trim()) n++;
  if(adv.ship.trim()) n++;
  if(adv.capital) n++;
  if(!showCamps) n++;
  if((adv.heat||30)!==30) n++;
  return n;
}
function anyFilterActive(){return activeFilterCount()>0}
function advFilterCount(){
  let n=0;
  if(adv.pilots>0) n++;
  if(adv.kills>0) n++;
  if(adv.isk>0) n++;
  if((adv.heat||30)!==30) n++;
  if(adv.region) n++;
  if(adv.ally.trim()) n++;
  if(adv.corp.trim()) n++;
  if(adv.ship.trim()) n++;
  if(adv.capital) n++;
  return n;
}
function filterSummaryText(){
  const parts=[];
  if(kind==='fight') parts.push('только крупные бои');
  else if(kind==='gang') parts.push('только ганги');
  if(!darkExcluded) parts.push('DarkSide не скрыт');
  if(secSet.size) parts.push('секьюрити: '+[...secSet].map(x=>({high:'высокий',low:'низкий',null:'нулевой'}[x]||x)).join('/'));
  if(origin&&radius>0) parts.push(`радиус ${radius} от ${info(origin).name}`);
  if(adv.region) parts.push(`регион ${adv.region}`);
  if(adv.pilots) parts.push(`пилоты ≥ ${adv.pilots}`);
  if(adv.kills) parts.push(`потери ≥ ${adv.kills}`);
  if(adv.isk) parts.push(`ISK ≥ ${isk(adv.isk)}`);
  if(adv.ally.trim()) parts.push(`альянс «${adv.ally.trim()}»`);
  if(adv.corp.trim()) parts.push(`корпорация «${adv.corp.trim()}»`);
  if(adv.ship.trim()) parts.push(`корабль «${adv.ship.trim()}»`);
  if(adv.capital) parts.push('только с капиталами');
  if((adv.heat||30)!==30) parts.push(`период ${periodShort(adv.heat)}`);
  if(!showCamps) parts.push('кемпы скрыты');
  return parts.join(' · ');
}
function pulsePhase(id){if(reduceMotion()) return 0;return (Math.sin(performance.now()/720+(+id%9)*0.85)+1)/2}

function rgba(hex,a){
  let h=String(hex||'').trim().replace('#','');
  if(h.length===3) h=h.split('').map(x=>x+x).join('');
  if(!/^[0-9a-f]{6}$/i.test(h)) return hex;
  const n=parseInt(h,16);
  return `rgba(${n>>16&255},${n>>8&255},${n&255},${a})`;
}
function makeBlob(color){
  const c=document.createElement('canvas');c.width=c.height=128;
  const x=c.getContext('2d'),gr=x.createRadialGradient(64,64,0,64,64,64);
  gr.addColorStop(0,rgba(color,.95));gr.addColorStop(.35,rgba(color,.5));gr.addColorStop(1,rgba(color,0));
  x.fillStyle=gr;x.fillRect(0,0,128,128);return c;
}
function readPalette(){
  const cs=getComputedStyle(document.documentElement),v=n=>cs.getPropertyValue(n).trim();
  C={star:v('--map-star'),gate:v('--map-gate'),region:v('--map-region'),hot:v('--hot'),gang:v('--gang'),camp:v('--camp'),accent:v('--accent'),fg:v('--fg'),dim:v('--dim'),you:v('--you'),tipBg:v('--tip-bg')};
  blobHot=makeBlob(C.hot);blobGang=makeBlob(C.gang);
}

function fitTarget(){
  const w=cv.clientWidth||1,h=cv.clientHeight||1,k=Math.min(w,h)/1080;
  return {k,x:(w-1000*k)/2,y:(h-1000*k)/2};
}
function fitView(){view=fitTarget()}
function saveMapView(){try{localStorage.setItem('zames-map-view',JSON.stringify(view))}catch(e){}showToast('Вид карты сохранён')}
function restoreMapView(){try{const raw=localStorage.getItem('zames-map-view');if(!raw) return;const v=JSON.parse(raw);if(v&&Number.isFinite(v.k)&&Number.isFinite(v.x)&&Number.isFinite(v.y)){view={k:v.k,x:v.x,y:v.y};requestDraw()}}catch(e){}}
function zoomAt(f,cx,cy){
  const k=clamp(view.k*f,.15,40),r=k/view.k;
  view={k,x:cx-(cx-view.x)*r,y:cy-(cy-view.y)*r};
  requestDraw();
}
function animateView(to,dur=420){
  if(!to) return;
  if(reduceMotion()){view=to;anim=null;requestDraw();return}
  anim={t0:performance.now(),dur,from:{...view},to};
  requestDraw();
}
function flyTo(id){
  const s=sys.get(+id);if(!s){pendingFly=+id;return}
  pendingFly=null;
  if(window.matchMedia&&matchMedia('(max-width:760px)').matches){
    const box=$('mapbox');
    if(box&&box.scrollIntoView){
      box.scrollIntoView({block:'start',behavior:reduceMotion()?'auto':'smooth'});
    }
  }
  const w=cv.clientWidth||1,h=cv.clientHeight||1,k=clamp(Math.max(view.k,6),6,12);
  animateView({k,x:w/2-s.x*k,y:h/2-s.y*k});
}
function requestDraw(){if(!raf) raf=requestAnimationFrame(frame)}
function frame(now){
  raf=0;
  if(anim){
    const t=clamp((now-anim.t0)/anim.dur,0,1),e=t<.5?8*t*t*t*t:1-Math.pow(-2*t+2,4)/2;
    view={k:anim.from.k+(anim.to.k-anim.from.k)*e,x:anim.from.x+(anim.to.x-anim.from.x)*e,y:anim.from.y+(anim.to.y-anim.from.y)*e};
    if(t>=1) anim=null;
    draw();
    if(anim||(flashId!=null&&now<flashUntil)) requestDraw();
    return;
  }
  draw();
  if(flashId!=null&&now<flashUntil) requestDraw();
}
function markFlash(id){
  id=+id||0;if(!id||!sys.has(id)) return;
  selected=id;flashId=id;flashUntil=performance.now()+1400;requestDraw();
}

function syncTouchAction(){
  if(window.matchMedia&&matchMedia('(max-width:760px)').matches){
    const fitK=fitTarget().k||1;
    cv.style.touchAction=view.k<=fitK*1.05?'pan-y':'none';
  }else cv.style.touchAction='';
}
function drawRouteArrows(pts,color){
  if(!pts||pts.length<2) return;
  const segs=[];let total=0;
  for(let i=1;i<pts.length;i++){
    const [x1,y1]=pts[i-1],[x2,y2]=pts[i],dx=x2-x1,dy=y2-y1,len=Math.hypot(dx,dy);
    if(len<0.01) continue;
    segs.push({x1,y1,ux:dx/len,uy:dy/len,len,start:total});total+=len;
  }
  if(total<10||!segs.length) return;
  const spacing=Math.min(54,Math.max(24,total/2)),size=clamp(4.2+Math.sqrt(view.k)*.6,4.5,6.6);
  const ds=[];
  if(total<40){ds.push(total/2)}
  else{
    const phase=reduceMotion()?spacing/2:((performance.now()/34)%spacing);
    for(let d=phase;d<total;d+=spacing) ds.push(d);
    if(!ds.length) ds.push(total/2);
  }
  g.save();g.fillStyle=color||C.gang;g.strokeStyle=C.tipBg;g.lineWidth=1;
  for(const d of ds){
    let seg=segs[0];
    for(const s of segs){if(d>=s.start&&d<=s.start+s.len){seg=s;break}}
    const t=d-seg.start,mx=seg.x1+seg.ux*t,my=seg.y1+seg.uy*t,ux=seg.ux,uy=seg.uy;
    g.beginPath();
    g.moveTo(mx+ux*size,my+uy*size);
    g.lineTo(mx-ux*size+uy*size*.72,my-uy*size-ux*size*.72);
    g.lineTo(mx-ux*size-uy*size*.72,my-uy*size+ux*size*.72);
    g.closePath();g.stroke();g.fill();
  }
  g.restore();
}
function clusterList(){
  const k=view.k;if(k>=CLUSTER_ZOOM||!sys.size) return null;
  const items=[];
  if(kind!=='gang') for(const f of st.active||[]){if(eventOk(f)) items.push(+f.system_id)}
  if(kind!=='fight') for(const q of st.gangs||[]){if(eventOk(q)) items.push(+q.system_id)}
  if(kind==='all') for(const c of st.camps||[]){if(eventOk(c)) items.push(+c.system_id)}
  const cell=64,groups=new Map(),w=cv.clientWidth,h=cv.clientHeight;
  for(const id of items){
    const s=sys.get(id);if(!s) continue;
    const x=s.x*k+view.x,y=s.y*k+view.y;
    if(x<-20||x>w+20||y<-20||y>h+20) continue;
    const key=Math.floor(x/cell)+':'+Math.floor(y/cell);
    let grp=groups.get(key);
    if(!grp){grp={n:0,ids:new Set(),wx:0,wy:0};groups.set(key,grp)}
    grp.n++;grp.ids.add(id);grp.wx+=s.x;grp.wy+=s.y;
  }
  const out=[];
  for(const grp of groups.values()){
    if(grp.n<2) continue;
    const wx=grp.wx/grp.n,wy=grp.wy/grp.n;
    out.push({n:grp.n,ids:[...grp.ids],wx,wy,x:wx*k+view.x,y:wy*k+view.y});
  }
  return out.length?out:null;
}
function drawMinimap(w,h){
  const mini=$('minimap');if(!mini) return;
  if(!showMinimap){mini.hidden=true;return}
  mini.hidden=false;
  const mw=mini.clientWidth||150,mh=mini.clientHeight||108,dpr=Math.min(window.devicePixelRatio||1,2);
  if(mini.width!==Math.round(mw*dpr)||mini.height!==Math.round(mh*dpr)){mini.width=Math.round(mw*dpr);mini.height=Math.round(mh*dpr)}
  const c=mini.getContext('2d');if(!c) return;
  c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,mw,mh);
  const b=mapBounds,sx=b.maxX-b.minX||1,sy=b.maxY-b.minY||1;
  c.fillStyle=C.tipBg||'#0a182b';c.fillRect(0,0,mw,mh);
  c.fillStyle=C.star||'#7b8ca6';c.globalAlpha=.55;
  let i=0;
  for(const s of sys.values()){
    if((i++%3)!==0) continue;
    if(wormholeMode&&!s.wh) continue;
    const x=(s.x-b.minX)/sx*mw,y=(s.y-b.minY)/sy*mh;
    c.fillRect(x,y,1,1);
  }
  c.globalAlpha=1;
  const wx0=(0-view.x)/view.k,wy0=(0-view.y)/view.k,wx1=(w-view.x)/view.k,wy1=(h-view.y)/view.k;
  let rx=(wx0-b.minX)/sx*mw,ry=(wy0-b.minY)/sy*mh,rw=Math.max(4,(wx1-wx0)/sx*mw),rh=Math.max(4,(wy1-wy0)/sy*mh);
  const x0=Math.max(0,rx),y0=Math.max(0,ry),x1=Math.min(mw,rx+rw),y1=Math.min(mh,ry+rh);
  if(x1>x0&&y1>y0){rx=x0;ry=y0;rw=x1-x0;rh=y1-y0;
  c.strokeStyle=C.accent||'#4cc3f0';c.lineWidth=1;c.strokeRect(rx,ry,rw,rh);
  c.fillStyle=rgba(C.accent||'#4cc3f0',.12);c.fillRect(rx,ry,rw,rh);}
}
function draw(){
  const w=cv.clientWidth,h=cv.clientHeight;if(!w||!h) return;
  syncTouchAction();
  const dpr=Math.min(window.devicePixelRatio||1,2),cw=Math.round(w*dpr),ch=Math.round(h*dpr);
  if(cv.width!==cw||cv.height!==ch){cv.width=cw;cv.height=ch}
  g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,w,h);
  if(!sys.size) return;
  const k=view.k,x0=view.x,y0=view.y,labelBoxes=[];
  if(gatePts&&gatePts.length&&k>.25){
    g.save();g.translate(x0,y0);g.scale(k,k);
    g.strokeStyle=C.gate;g.lineWidth=1/k;g.globalAlpha=Math.min(.5,.22+Math.max(0,k-.4)*.2);
    g.beginPath();
    for(let i=0;i<gatePts.length;i+=4){g.moveTo(gatePts[i],gatePts[i+1]);g.lineTo(gatePts[i+2],gatePts[i+3])}
    g.stroke();g.restore();g.globalAlpha=1;
  }
  if(wormholeMode&&whGrid){
    const G=whGrid;
    for(let gi=0;gi<G.names.length;gi++){
      const ox=(gi%G.cols)*G.cellW,oy=Math.floor(gi/G.cols)*G.cellH;
      const x=ox*k+x0,y=oy*k+y0,ww=G.cellW*k,hh=G.cellH*k;
      if(x+ww<-40||x>w+40||y+hh<-40||y>h+40) continue;
      const pad=Math.min(ww,hh)*.045;
      g.save();
      g.fillStyle=rgba(C.accent,.045);g.strokeStyle=rgba(C.accent,.22);g.lineWidth=1;
      const rx=x+pad,ry=y+pad,rw=ww-pad*2,rh=hh-pad*2,rad=Math.max(4,Math.min(14,Math.min(rw,rh)*.08));
      g.beginPath();
      if(g.roundRect) g.roundRect(rx,ry,rw,rh,rad);else g.rect(rx,ry,rw,rh);
      g.fill();g.stroke();
      g.restore();
    }
  }
  const fa=filterActive(),r=Math.min(2.3,Math.max(w<500?1.15:.85,k*.85));
  g.fillStyle=C.star;g.globalAlpha=fa?.24:.95;
  for(const s of sys.values()){
    if(wormholeMode && !s.wh) continue;
    if(fa&&!inRadius(s.id)) continue;
    const x=s.x*k+x0,y=s.y*k+y0;
    if(x<-3||x>w+3||y<-3||y>h+3) continue;
    g.fillRect(x-r,y-r,r*2,r*2);
  }
  g.globalAlpha=1;
  if(showHeat&&kind!=='gang'&&blobHot){
    for(const hd of heatList()){
      const id=hd[0],n=hd[1],ago=hd[2];
      if(!ok(id)) continue;
      const s=sys.get(id);if(!s) continue;
      const x=s.x*k+x0,y=s.y*k+y0;
      if(x<-140||x>w+140||y<-140||y>h+140) continue;
      const rr=(11+Math.sqrt(n)*8)*clamp(Math.sqrt(k),.85,1.8);
      g.globalAlpha=clamp(.82-ago/42,.16,.82);
      g.drawImage(blobHot,x-rr,y-rr,rr*2,rr*2);
    }
    g.globalAlpha=1;
  }
  const cl=clusterList();
  if(kind!=='fight'&&!cl){
    g.lineJoin='round';g.lineCap='round';
    for(const q of st.gangs){
      if(!eventOk(q)) continue;
      const path=gangPath(q.trail),pts=[];
      for(const id of path){const s=sys.get(id);if(s)pts.push([s.x*k+x0,s.y*k+y0])}
      if(!pts.length) continue;
      g.strokeStyle=C.gang;g.fillStyle=C.gang;g.lineWidth=2;g.globalAlpha=.88;
      g.beginPath();pts.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));g.stroke();
      drawRouteArrows(pts);
      const counts=new Map((q.trail_meta||[]).map(p=>[+p.system_id,+p.kills||0]));
      const trailIds=(q.trail||[]).map(x=>+x);
      for(let i=0;i<trailIds.length-1;i++){
        const s=sys.get(trailIds[i]);if(!s) continue;
        const x=s.x*k+x0,y=s.y*k+y0,rr=clamp(2.2+Math.sqrt(counts.get(trailIds[i])||1)*.7,2.4,4.6);
        g.beginPath();g.arc(x,y,rr,0,Math.PI*2);g.fillStyle=C.tipBg;g.fill();
        g.strokeStyle=C.gang;g.lineWidth=1.4;g.stroke();
      }
      const [lx,ly]=pts[pts.length-1];
      g.beginPath();g.arc(lx,ly,4.5,0,Math.PI*2);g.fillStyle=C.gang;g.fill();
      g.strokeStyle=C.tipBg;g.lineWidth=1.5;g.stroke();
    }
    g.globalAlpha=1;
  }
  if(kind==='all'&&!cl){
    for(const c of st.camps||[]){
      if(!eventOk(c)) continue;
      const s=sys.get(+c.system_id);if(!s) continue;
      const x=s.x*k+x0,y=s.y*k+y0;
      if(x<-50||x>w+50||y<-50||y>h+50) continue;
      const hot=!!c.hot,ph=pulsePhase(c.system_id+3000);
      const rr=(hot?10:8)+ph*1.3;
      g.save();g.translate(x,y);g.rotate(Math.PI/4);
      g.fillStyle=C.tipBg;g.strokeStyle=hot?C.hot:C.camp;g.lineWidth=2;g.globalAlpha=.96;
      g.fillRect(-rr,-rr,rr*2,rr*2);g.strokeRect(-rr,-rr,rr*2,rr*2);
      g.globalAlpha=.35;g.lineWidth=1;g.strokeRect(-rr-4,-rr-4,(rr+4)*2,(rr+4)*2);
      g.restore();g.globalAlpha=1;
      const label=trEn((hot?'ГОРЯЧИЙ КЕМП · ':'КЕМП · ')+c.pilots);
      g.font='600 11px '+MONO;
      const tw=g.measureText(label).width,lx=x+rr+8,ly=y-4;
      const box=[lx-4,ly-12,lx+tw+4,ly+4];
      if(!labelBoxes.some(p=>box[0]<p[2]&&box[2]>p[0]&&box[1]<p[3]&&box[3]>p[1])){
        labelBoxes.push(box);
        g.globalAlpha=.84;g.fillStyle=C.tipBg;g.fillRect(lx-4,ly-12,tw+8,16);
        g.globalAlpha=1;g.fillStyle=hot?C.hot:C.camp;g.fillText(label,lx,ly);
      }else{g.globalAlpha=1}
    }
  }
  if(cl&&cl.length){
    for(const cc of cl){
      const rr=10+Math.sqrt(cc.n)*4.2,col=(kind==='all'&&!st.active.some(f=>eventOk(f)&&cc.ids.includes(+f.system_id)))?C.camp:C.accent;
      g.beginPath();g.arc(cc.x,cc.y,rr,0,Math.PI*2);
      g.fillStyle=rgba(col,.17);g.globalAlpha=.95;g.fill();
      g.strokeStyle=col;g.lineWidth=1.6;g.stroke();g.globalAlpha=1;
      g.fillStyle=C.fg;g.font='700 11px '+MONO;g.textAlign='center';g.textBaseline='middle';
      g.fillText(String(cc.n),cc.x,cc.y+0.5);
      g.textAlign='left';g.textBaseline='alphabetic';
      cc.r=rr;cc.col=col;
    }
  }
  if(cl&&cl.length&&kind!=='fight'){
    for(const q of st.gangs||[]){
      if(!eventOk(q)) continue;
      const pts=[];
      for(const id of gangPath(q.trail)){const s=sys.get(+id);if(s)pts.push([s.x*k+x0,s.y*k+y0])}
      if(pts.length<2) continue;
      g.strokeStyle=C.gang;g.lineWidth=1.5;g.globalAlpha=.75;
      g.beginPath();pts.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));g.stroke();g.globalAlpha=1;
    }
  }
  if(kind!=='gang'&&!cl){
    for(const f of st.active){
      if(!eventOk(f)) continue;
      const s=sys.get(f.system_id);if(!s) continue;
      const x=s.x*k+x0,y=s.y*k+y0;
      if(x<-50||x>w+50||y<-50||y>h+50) continue;
      const ph=pulsePhase(f.system_id);
      const rr=13+Math.sqrt(f.kills)*2.2+ph*1.6;
      g.strokeStyle=C.hot;g.lineWidth=1.7;g.globalAlpha=.94-ph*.2;
      g.beginPath();g.arc(x,y,rr,0,Math.PI*2);g.stroke();
      g.globalAlpha=.24+ph*.24;g.lineWidth=1;
      g.beginPath();g.arc(x,y,rr+5+ph*3,0,Math.PI*2);g.stroke();
      g.globalAlpha=1;
      const label=`${s.name} · ${f.pilots}`;
      g.font='600 11px '+MONO;
      const tw=g.measureText(label).width,lx=x+rr+6,ly=y-4;
      const box=[lx-4,ly-12,lx+tw+4,ly+4];
      if(!labelBoxes.some(p=>box[0]<p[2]&&box[2]>p[0]&&box[1]<p[3]&&box[3]>p[1])){
        labelBoxes.push(box);
        g.globalAlpha=.8;g.fillStyle=C.tipBg;g.fillRect(lx-4,ly-12,tw+8,16);
        g.globalAlpha=1;g.fillStyle=C.fg;g.fillText(label,lx,ly);
      }else{g.globalAlpha=1}
    }
  }
  const narrow=cv.clientWidth<520;
  if(k<2.9&&!(narrow&&k<.55)){
    const alpha=clamp(1-(k-1)*0.04,.88,1);
    g.font='600 12px '+SANS;g.textAlign='center';g.textBaseline='middle';
    const placed=labelBoxes;
    for(const rg of regions){
      if(wormholeMode&&!isWormholeRegion(rg.name)) continue;
      const x=rg.x*k+x0,y=rg.y*k+y0;
      if(x<40||x>w-40||y<18||y>h-18) continue;
      const text=rg.name.toUpperCase(),tw=g.measureText(text).width;
      if(tw>w-20) continue;
      const box=[x-tw/2-6,y-8,x+tw/2+6,y+8];
      if(placed.some(p=>box[0]<p[2]&&box[2]>p[0]&&box[1]<p[3]&&box[3]>p[1])) continue;
      placed.push(box);
      g.fillStyle=C.region;g.globalAlpha=alpha;g.fillText(text,x,y);
    }
    g.globalAlpha=1;g.textAlign='left';g.textBaseline='alphabetic';
  }
  if(showLabels&&k>4.6){
    g.font='500 12px '+SANS;g.fillStyle=C.dim;g.globalAlpha=.94;
    const prio=new Map();
    if(origin) prio.set(+origin,0);
    if(selected) prio.set(+selected,0);
    if(hover!=null) prio.set(+hover,0);
    if(kind!=='gang') for(const f of st.active){if(eventOk(f)&&!prio.has(+f.system_id)) prio.set(+f.system_id,1)}
    if(kind!=='fight') for(const q of st.gangs){if(eventOk(q)&&!prio.has(+q.system_id)) prio.set(+q.system_id,1)}
    if(kind==='all') for(const c of st.camps||[]){if(eventOk(c)&&!prio.has(+c.system_id)) prio.set(+c.system_id,1)}
    const labels=[];
    for(const s of sys.values()){
      if(wormholeMode && !s.wh) continue;
      if(fa&&!inRadius(s.id)) continue;
      const x=s.x*k+x0,y=s.y*k+y0;
      if(x<0||x>w||y<0||y>h) continue;
      labels.push({s,x,y,p:prio.has(s.id)?prio.get(s.id):2});
    }
    labels.sort((a,b)=>a.p-b.p);
    const placed=labelBoxes;
    for(const {s,x,y} of labels){
      const tw=g.measureText(s.name).width;
      const box=[x+4,y-11,x+8+tw,y+5];
      if(box[2]>w||box[3]>h) continue;
      if(placed.some(p=>box[0]<p[2]&&box[2]>p[0]&&box[1]<p[3]&&box[3]>p[1])) continue;
      placed.push(box);
      g.fillText(s.name,x+6,y+3);
    }
    g.globalAlpha=1;
  }
  if(routeTo&&sys.has(+routeTo)){
    const rt=battleRoute(routeTo);
    if(rt&&rt.jumps>0){
      const pts=rt.path.map(id=>{const s=sys.get(+id);return s?[s.x*k+x0,s.y*k+y0]:null}).filter(Boolean);
      if(pts.length>1){
        g.save();g.strokeStyle=C.accent;g.lineWidth=2.2;g.globalAlpha=.95;g.setLineDash([8,6]);
        g.beginPath();pts.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));g.stroke();
        g.restore();
        drawRouteArrows(pts,C.accent);
        const [ex,ey]=pts[pts.length-1];
        g.strokeStyle=C.accent;g.fillStyle=C.tipBg;g.lineWidth=2;g.globalAlpha=1;
        g.beginPath();g.arc(ex,ey,6,0,Math.PI*2);g.fill();g.stroke();
      }
    }
  }
  if(origin&&sys.has(origin)){
    const s=sys.get(origin),x=s.x*k+x0,y=s.y*k+y0;
    g.strokeStyle=C.accent;g.lineWidth=1.5;g.globalAlpha=.95;
    g.beginPath();g.arc(x,y,11,0,Math.PI*2);g.stroke();
    g.beginPath();g.moveTo(x-17,y);g.lineTo(x-6,y);g.moveTo(x+6,y);g.lineTo(x+17,y);g.moveTo(x,y-17);g.lineTo(x,y-6);g.moveTo(x,y+6);g.lineTo(x,y+17);g.stroke();
    g.globalAlpha=1;
  }
  if(selected&&sys.has(selected)){
    const s=sys.get(selected),x=s.x*k+x0,y=s.y*k+y0;
    g.save();
    g.strokeStyle=C.accent;g.fillStyle=C.accent;g.lineWidth=1.8;g.globalAlpha=.16;
    g.beginPath();g.arc(x,y,15,0,Math.PI*2);g.fill();
    g.globalAlpha=.9;g.beginPath();g.arc(x,y,15,0,Math.PI*2);g.stroke();
    g.restore();
  }
  if(flashId!=null&&sys.has(flashId)){
    const now=performance.now();
    if(now<flashUntil){
      const t=(now-(flashUntil-1400))/1400,s=sys.get(flashId),x=s.x*k+x0,y=s.y*k+y0;
      const r=22+(1-Math.pow(1-clamp(t,0,1),3))*44;
      g.save();g.strokeStyle=C.accent;g.lineWidth=3*(1-clamp(t,0,1))+.8;g.globalAlpha=(1-clamp(t,0,1))*.9;
      g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.stroke();g.restore();
    }else flashId=null;
  }
  if(hover&&sys.has(hover)){
    const s=sys.get(hover),x=s.x*k+x0,y=s.y*k+y0;
    g.strokeStyle=C.fg;g.lineWidth=1;g.globalAlpha=.7;
    g.beginPath();g.arc(x,y,7,0,Math.PI*2);g.stroke();g.globalAlpha=1;
  }
  const me=st.me;
  if(me&&me.logged_in&&me.system_id&&sys.has(+me.system_id)){
    const s=sys.get(+me.system_id),x=s.x*k+x0,y=s.y*k+y0;
    g.strokeStyle=C.you;g.fillStyle=C.you;g.lineWidth=2;g.globalAlpha=.95;
    g.beginPath();g.arc(x,y,9,0,Math.PI*2);g.stroke();
    g.beginPath();g.arc(x,y,3.2,0,Math.PI*2);g.fill();
    const label=trEn('ВЫ · '+(me.name||'пилот'));
    g.font='700 11px '+MONO;
    const tw=g.measureText(label).width,lx=x+13,ly=y-5;
    g.globalAlpha=.85;g.fillStyle=C.tipBg;g.fillRect(lx-4,ly-12,tw+8,16);
    g.globalAlpha=1;g.fillStyle=C.you;g.fillText(label,lx,ly);
    g.globalAlpha=1;
  }
  drawMinimap(w,h);
}
function updateUpdated(){
  const el=$('updated'),app=document.querySelector('.app');
  const stale=st.error||(st.loaded&&!st.feed_ok)||(!!lastOkAt&&Date.now()-lastOkAt>90000);
  app.classList.toggle('is-stale',stale);
  if(!lastOkAt){el.textContent=st.error?'данные устарели':'обновлено —';return}
  const ago=Math.max(0,Math.floor((Date.now()-lastOkAt)/1000));
  const rel=ago<5?'только что':ago<60?`${ago} с назад`:ago<3600?`${Math.floor(ago/60)} мин назад`:`${Math.floor(ago/3600)} ч назад`;
  el.textContent=(st.cached?'сохранённые данные · ':'')+(stale?'данные устарели · обновлено ':'обновлено ')+rel;
}
function updateTimers(){
  if(st.error){const el=$('feedRetryIn');if(el) el.textContent=String(Math.max(0,Math.ceil((retryAt-Date.now())/1000)))}
  if(mapError){const el=$('mapRetryIn');if(el) el.textContent=String(Math.max(0,Math.ceil((mapRetryAt-Date.now())/1000)))}
  updateUpdated();
}
function renderFeedError(){
  const box=$('feedError');
  if(!st.error){box.hidden=true;box.innerHTML='';return}
  if(box.hidden||!$('feedRetryIn')){
    box.innerHTML='<span>Нет связи с сервером. Повтор через <b id="feedRetryIn">15</b> с.</span><button type="button" class="retry-btn" id="feedRetry">Повторить</button>';
    box.hidden=false;
  }
  const el=$('feedRetryIn');
  if(el) el.textContent=String(Math.max(0,Math.ceil((retryAt-Date.now())/1000)));
}
function feedLocked(){const m=st.me||{};return !!(m.logged_in&&!m.full_access)}
function updateFeed(){
  const pill=$('feedPill'),txt=$('feedText');
  let detail;
  if(st.error){pill.dataset.state='bad';txt.textContent=st.loaded?'Нет связи · кэш':'Нет связи';detail='Лента молчит: сервер не отвечает — повторю запрос автоматически'}
  else if(feedLocked()){pill.dataset.state='wait';txt.textContent='Нет доступа';detail='Введите пароль DarkSide, чтобы увидеть ленту'}
  else if(!st.loaded){pill.dataset.state='wait';txt.textContent='Подключение';detail='Загружаю данные ленты'}
  else if(st.cached){pill.dataset.state='wait';txt.textContent='Сохранённые данные';detail='Показаны сохранённые данные ленты; обновляю с сервера'}
  else if(st.feed_ok){pill.dataset.state='ok';txt.textContent='Лента активна';detail='Лента zKillboard активна'}
  else{pill.dataset.state='wait';txt.textContent='Лента молчит';detail='Лента молчит: нет данных от zKillboard — повторим через 15 с'}
  pill.title=detail;
  pill.setAttribute('aria-label',`Статус ленты: ${detail}`);
  updateUpdated();
}
const STATUS_IND={none:'Все системы работают',minor:'Незначительные сбои',major:'Крупный сбой',critical:'Критический сбой',maintenance:'Плановые работы'};
const COMP_ST={operational:'Работает',degraded_performance:'Замедление',partial_outage:'Частичные сбои',major_outage:'Крупный сбой',under_maintenance:'Обслуживание'};
const INC_ST={investigating:'Расследуется',identified:'Причина найдена',monitoring:'Наблюдение',verifying:'Проверка',resolved:'Решено',scheduled:'Запланировано',in_progress:'Идёт',completed:'Завершено'};
const IMPACT_ST={none:'Без влияния',minor:'Незначительное',major:'Крупное',critical:'Критическое',maintenance:'Обслуживание'};
let statusData=null,statusBusy=false,statusPinned=false,statusHideT=null;
const statusPopEl=$('statusPop'),feedPillEl=$('feedPill');
function statusSafeUrl(u){u=String(u||'');return /^https:\/\//.test(u)?u:''}
function statusCompRow(c,indent){
  const st=String(c.status||'unknown'),cls='status-row'+(indent?' status-indent':'');
  return `<div class="${cls}" data-state="${esc(st)}"><i class="status-dot"></i><b>${esc(c.name||'—')}</b><span>${esc(COMP_ST[st]||st)}</span></div>`;
}
function renderStatus(){
  if(statusPopEl.hidden) return;
  if(!statusData){statusPopEl.innerHTML='<p class="status-note">Загружаю статус EVE Online…</p>';return}
  const d=statusData,ind=STATUS_IND[d.indicator]?d.indicator:'unknown';
  const comps=Array.isArray(d.components)?d.components:[];
  const tr=d.tranquility||comps.find(c=>String(c.name||'').toLowerCase()==='tranquility')||null;
  const children=c=>comps.filter(x=>x&&!x.is_group&&c&&x.group&&x.group===c.name);
  const trKids=children(tr);
  const groups=comps.filter(c=>c&&c.is_group&&c.name!=='Tranquility');
  const groupNames=new Set(groups.map(g=>g.name));
  const rest=comps.filter(c=>c&&!c.is_group&&c.name!=='Tranquility'&&!(c.group&&(c.group==='Tranquility'||groupNames.has(c.group))));
  let body='';
  if(tr){
    body+=`<div class="status-section"><div class="status-sec-title">Tranquility</div><div class="status-row status-group-head" data-state="${esc(tr.status||'unknown')}"><i class="status-dot"></i><b>${esc(tr.name||'Tranquility')}</b><span>${esc(COMP_ST[tr.status]||tr.status||'Неизвестно')}</span></div>${trKids.map(c=>statusCompRow(c,true)).join('')}</div>`;
  }
  if(groups.length){
    body+=`<div class="status-section"><div class="status-sec-title">Сервисы и группы</div>${groups.map(g=>`<div class="status-group"><div class="status-row status-group-head" data-state="${esc(g.status||'unknown')}"><i class="status-dot"></i><b>${esc(g.name)}</b><span>${esc(COMP_ST[g.status]||g.status||'Неизвестно')}</span></div>${children(g).map(c=>statusCompRow(c,true)).join('')}</div>`).join('')}</div>`;
  }
  if(rest.length){
    body+=`<div class="status-section"><div class="status-sec-title">Остальные компоненты</div>${rest.map(c=>statusCompRow(c,false)).join('')}</div>`;
  }
  const incs=Array.isArray(d.incidents)?d.incidents:[];
  if(incs.length){
    body+=`<div class="status-section"><div class="status-sec-title">Инциденты</div>${incs.map(inc=>{
      const u=statusSafeUrl(inc.shortlink),name=esc(inc.name||'Инцидент');
      const imp=IMPACT_ST[inc.impact]||inc.impact||'',st=INC_ST[inc.status]||inc.status||'';
      return `<div class="status-row" data-state="${esc(inc.impact||'')}"><i class="status-dot"></i><b>${u?`<a class="status-src" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${name}</a>`:name}</b><span>${esc([imp,st].filter(Boolean).join(' · '))}</span></div>`;
    }).join('')}</div>`;
  }
  const mts=(Array.isArray(d.scheduled_maintenances)?d.scheduled_maintenances:[]).filter(m=>m&&m.status!=='completed');
  if(mts.length){
    body+=`<div class="status-section"><div class="status-sec-title">Плановые работы</div>${mts.map(m=>{
      const u=statusSafeUrl(m.shortlink),name=esc(m.name||'Работы');
      const st=INC_ST[m.status]||m.status||'';
      return `<div class="status-row" data-state="${esc(m.status||'')}"><i class="status-dot"></i><b>${u?`<a class="status-src" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${name}</a>`:name}</b><span>${esc(st)}</span></div>`;
    }).join('')}</div>`;
  }
  const overall=STATUS_IND[ind]||d.description||'Статус EVE Online';
  const note=(!d.ok&&STATUS_IND[ind]&&d.description)?`<p class="status-note">${esc(d.description)}</p>`:'';
  const src=statusSafeUrl(d.url)||'https://status.eveonline.com/';
  statusPopEl.innerHTML=`<div class="status-head"><div class="status-title"><a href="${esc(src)}" target="_blank" rel="noopener noreferrer">Статус EVE Online ↗</a></div></div><div class="status-overall" data-state="${esc(ind)}"><i class="status-dot"></i><span>${esc(overall)}</span></div>${note}${body}<p class="status-note"><a class="status-src" href="${esc(src)}" target="_blank" rel="noopener noreferrer">status.eveonline.com ↗</a></p>`;
}
async function loadStatus(force){
  if(statusBusy) return;
  if(!force&&statusData&&Date.now()-(statusData._at||0)<60000){renderStatus();return}
  statusBusy=true;
  try{
    const r=await fetch('/api/status',{cache:'no-store'});
    if(!r.ok) throw new Error('status '+r.status);
    const data=await r.json();
    statusData={...data,_at:Date.now()};
  }catch(e){
    if(!statusData) statusData={ok:false,indicator:'unknown',description:'Статус EVE Online временно недоступен',components:[],incidents:[],scheduled_maintenances:[],_at:Date.now()};
  }
  statusBusy=false;
  renderStatus();
}
function openStatus(pin){
  clearTimeout(statusHideT);
  if(pin) statusPinned=true;
  statusPopEl.hidden=false;feedPillEl.setAttribute('aria-expanded','true');
  renderStatus();loadStatus(false);
}
function closeStatus(){
  clearTimeout(statusHideT);statusPinned=false;
  statusPopEl.hidden=true;feedPillEl.setAttribute('aria-expanded','false');
}
function scheduleStatusClose(){
  clearTimeout(statusHideT);
  if(statusPinned) return;
  statusHideT=setTimeout(()=>{if(!statusPinned) closeStatus()},180);
}
if(feedPillEl&&statusPopEl){
  feedPillEl.addEventListener('mouseenter',()=>openStatus(false));
  feedPillEl.addEventListener('mouseleave',scheduleStatusClose);
  statusPopEl.addEventListener('mouseenter',()=>clearTimeout(statusHideT));
  statusPopEl.addEventListener('mouseleave',scheduleStatusClose);
  feedPillEl.addEventListener('focus',()=>openStatus(false));
  feedPillEl.addEventListener('blur',scheduleStatusClose);
  statusPopEl.addEventListener('focusin',()=>clearTimeout(statusHideT));
  statusPopEl.addEventListener('focusout',scheduleStatusClose);
  feedPillEl.addEventListener('click',e=>{
    e.preventDefault();
    if(!statusPopEl.hidden&&statusPinned) closeStatus();
    else openStatus(true);
  });
  feedPillEl.addEventListener('keydown',e=>{
    if(e.key==='Enter'||e.key===' '){
      e.preventDefault();
      if(!statusPopEl.hidden&&statusPinned) closeStatus();
      else openStatus(true);
    }else if(e.key==='Escape'&&!statusPopEl.hidden){
      e.preventDefault();e.stopPropagation();closeStatus();
    }
  });
  document.addEventListener('pointerdown',e=>{
    if(statusPopEl.hidden) return;
    if(!feedPillEl.contains(e.target)&&!statusPopEl.contains(e.target)) closeStatus();
  });
}
function zkUrl(id){return `https://zkillboard.com/system/${+id}/`}
function routeSource(){if(origin) return +origin;if(st.me&&st.me.logged_in&&st.me.system_id) return +st.me.system_id;return null}
let routeSrc=null,routeDist=null;
function refreshRouteDist(){
  const src=routeSource();
  if(!adj.size||!src){routeSrc=null;routeDist=null;return}
  if(src===routeSrc&&routeDist) return;
  routeSrc=src;routeDist=new Map([[src,0]]);
  const q=[src];
  for(let h=0;h<q.length;h++){
    const u=q[h],du=routeDist.get(u);
    for(const v of adj.get(u)||[]){if(!routeDist.has(v)){routeDist.set(v,du+1);q.push(v)}}
  }
}
function jumpsText(id){
  const src=routeSource();id=+id||0;
  if(!src) return null;
  refreshRouteDist();
  if(!routeDist) return null;
  if(id===src) return 0;
  const d=routeDist.get(id);
  return d==null?null:d;
}
function jumpPill(id){
  const jd=jumpsText(id);
  if(jd==null) return '';
  if(jd===0) return '<span class="fc-pill fc-here" title="Вы в этой системе">вы здесь</span>';
  const from=origin&&+origin===routeSource()?`от ${info(origin).name}`:'от вашей системы';
  return `<span class="fc-pill fc-jumps" title="${esc(jd+' '+plural(jd,'прыжок','прыжка','прыжков')+' по вратам '+from)}">${jd} ${plural(jd,'прыжок','прыжка','прыжков')}</span>`;
}
function fcRow(o,kind){
  const parts=[jumpPill(o.system_id)];
  if(isWhSystem(o.system_id)){
    const s=info(o.system_id),cls=whClassOf(s.region,s.name);
    if(cls) parts.push(`<span class="fc-pill fc-wh" title="${esc(whClassTip(cls))}">${esc(cls)}</span>`);
  }
  if(kind==='g'){
    const path=gangPath(o.trail),jumps=Math.max(0,path.length-1);
    if(jumps>0) parts.push(`<span class="fc-pill fc-route" title="Длина пути ганга по вратам">путь ${jumps} ${plural(jumps,'прыжок','прыжка','прыжков')}</span>`);
  }
  if(kind==='c'&&o.danger!=null){
    parts.push(`<span class="fc-pill fc-danger ${dangerClass(o.danger)}" title="Оценка опасности 0–100: киллы, уникальные пилоты, повторные жертвы">${o.hot?'горячий · ':''}опасность ${dangerLabel(o.danger)}</span>`);
    if(o.victims_hour!=null) parts.push(`<span class="fc-pill fc-hour" title="Жертвы этого кемпа в системе за последний час">жертв за час: <b>${+o.victims_hour||0}</b></span>`);
  }
  const caps=capitalInfo(o);
  if(caps.size){
    const arr=[...caps.values()].sort((a,b)=>b.n-a.n);
    const label=arr.slice(0,2).map(c=>`${c.name}${c.n>1?' ×'+c.n:''}`).join(' · ')+(arr.length>2?` +${arr.length-2}`:'');
    parts.push(`<button type="button" class="fc-pill fc-caps" data-cap-filter="1" title="${esc(arr.map(c=>c.name+' ×'+c.n).join(', '))} — нажмите, чтобы показать только события с капиталами">капиталы: ${esc(label)}</button>`);
  }
  const html=parts.filter(Boolean).join('');
  return html?`<span class="card-fc">${html}</span>`:'';
}
function shortestPath(from,to){
  from=+from;to=+to;if(!from||!to||!adj.size) return null;
  if(from===to) return [from];
  const prev=new Map([[from,null]]),q=[from];
  for(let h=0;h<q.length;h++){
    const u=q[h];
    for(const v of adj.get(u)||[]){
      if(prev.has(v)) continue;
      prev.set(v,u);
      if(v===to){const path=[];let cur=v;while(cur!=null){path.push(cur);cur=prev.get(cur)}return path.reverse()}
      q.push(v);
    }
  }
  return null;
}
const pathCache=new Map();
function gangPath(trail){
  const ids=(trail||[]).map(x=>+x).filter(x=>Number.isFinite(x)&&x>0);
  if(ids.length<2) return ids;
  const out=[ids[0]];
  for(let i=1;i<ids.length;i++){
    const a=ids[i-1],b=ids[i];
    let path=null;
    if(adj.size&&sys.has(a)&&sys.has(b)){
      const key=a+'>'+b;
      if(pathCache.has(key)) path=pathCache.get(key);
      else{path=shortestPath(a,b)||null;pathCache.set(key,path)}
    }
    if(path&&path.length>1){for(let j=1;j<path.length;j++) out.push(+path[j])}
    else if(out[out.length-1]!==b) out.push(b);
  }
  return out.filter((id,i)=>i===0||id!==out[i-1]);
}
function battleRoute(to){
  const from=routeSource();to=+to;
  if(!from||!to) return null;
  const path=shortestPath(from,to);if(!path) return null;
  return {from,to,path,jumps:path.length-1};
}
function dotlanRouteUrl(from,to){
  return `https://evemaps.dotlan.net/route/${encodeURIComponent(info(from).name||String(from))}:${encodeURIComponent(info(to).name||String(to))}`;
}
function toggleMapRoute(id){
  id=+id||0;if(!id) return;
  routeTo=routeTo===id?null:id;
  panel();requestDraw();
  if(mapPopId!=null) renderMapPop();
  showToast(routeTo?`Маршрут до ${info(id).name} на карте`:'Маршрут на карте скрыт');
}
function routeFromText(from){return (origin&&+origin===+from)?`от точки отсчёта ${esc(info(from).name)}`:`от вашей системы ${esc(info(from).name)}`}
let toastTimer=null;
function showToast(text){
  const el=$('toast');if(!el) return;
  el.textContent=text;el.hidden=false;
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>{el.hidden=true},2400);
}
async function copyText(text){
  try{if(navigator.clipboard&&window.isSecureContext){await navigator.clipboard.writeText(text);return true}}catch(e){}
  const ta=document.createElement('textarea');ta.value=text;ta.setAttribute('readonly','');ta.className='copy-buffer';
  document.body.appendChild(ta);ta.select();let ok=false;try{ok=document.execCommand('copy')}catch(e){}ta.remove();return ok;
}
function shareUrl(id){
  try{const u=new URL(location.href);u.searchParams.delete('login');u.searchParams.set('s',String(+id));u.searchParams.set('share','1');return u.href}
  catch(e){return location.href.split('#')[0]}
}
async function shareSystem(id){
  id=+id||0;if(!id) return;
  const s=info(id),url=shareUrl(id),title=`Бой в ${s.name||id} — Zames`,text=`Бой в ${s.name||id} · ${s.region||'New Eden'}`;
  if(navigator.share){
    try{await navigator.share({title,text,url});return}
    catch(e){if(e&&e.name==='AbortError') return}
  }
  showToast(await copyText(url)?'Ссылка на бой скопирована':'Не удалось скопировать ссылку');
}
function exportReportCsv(ev){
  if(!ev) return;
  const sides=brSides(ev);
  const rows=[['side','name','kills_lost','isk_lost','ships_lost']];
  sides.forEach((s,i)=>rows.push([i+1,s.name||'',+s.kills_lost||0,+s.isk_lost||0,(s.ships_lost||[]).map(t=>t.name+'x'+t.n).join('; ')]));
  const csv=rows.map(r=>r.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(',')).join('\n');
  const blob=new Blob([csv],{type:'text/csv'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;a.download=`battle-report-${+ev.system_id||0}.csv`;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  showToast(trEn('CSV сохранён'));
}
function exportReportHtml(ev){
  if(!ev) return;
  const sid=+ev.system_id||0,s=info(sid);
  const html=`<!DOCTYPE html><html lang="${uiLang}"><head><meta charset="utf-8"><title>Battle report ${esc(s.name||sid)}</title><style>body{font-family:sans-serif;padding:20px}h1{margin:0 0 8px} .m{margin:8px 0;color:#555}</style></head><body><h1>${esc(s.name||sid)}</h1><p class="m">${esc(s.region||'')} · Battle report</p><p class="m">${trEn('Пилоты: ')}${+ev.pilots||0} · ${trEn('Потери: ')}${+ev.kills||0} · ${trEn('Ущерб: ')}${isk(+ev.isk||0)} ISK · ${trEn('Длительность: ')}${durText(+ev.minutes||0)}</p><p class="m"><a href="${zkUrl(sid)}">zKillboard</a></p></body></html>`;
  const blob=new Blob([html],{type:'text/html'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;a.download=`battle-report-${sid}.html`;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  showToast(trEn('HTML сохранён'));
}
function exportReportImage(ev,mime){
  if(!ev) return;
  const sides=brSides(ev),kl=ev.kill_list||[],s=info(ev.system_id),sid=+ev.system_id||0;
  const cs=getComputedStyle(document.documentElement),css=n=>cs.getPropertyValue(n).trim();
  const bg=css('--panel')||'#10151c',panel2=css('--panel2')||'#151c25',fg=css('--fg')||'#e8eef5',dim=css('--dim')||'#93a1b1',accent=css('--accent')||'#5ea1ff',line=css('--line')||'#2a3441';
  const sideCols=['#4c9be8','#e0894a','#66bd6a','#c46fc0'];
  const showSides=sides.slice(0,4);
  const W=1200,pad=52,H=Math.round(176+84+Math.max(1,showSides.length)*108+260+94);
  const cv=document.createElement('canvas');cv.width=W;cv.height=H;
  const g=cv.getContext('2d');if(!g) return;
  const font=(weight,size,fam)=>`${weight} ${size}px ${fam||'Inter, Arial, sans-serif'}`;
  const fit=(text,maxW)=>{
    text=String(text||'');
    if(g.measureText(text).width<=maxW) return text;
    while(text.length>1&&g.measureText(text+'…').width>maxW) text=text.slice(0,-1);
    return text+'…';
  };
  g.fillStyle=bg;g.fillRect(0,0,W,H);
  g.fillStyle=accent;g.fillRect(0,0,W,7);
  g.textBaseline='alphabetic';
  g.fillStyle=accent;g.font=font(700,15,'ui-monospace, SFMono-Regular, monospace');g.fillText('BATTLE REPORT · ZAMES',pad,62);
  g.fillStyle=fg;g.font=font(800,42);g.fillText(fit(s.name||String(sid),W-pad*2),pad,116);
  g.fillStyle=dim;g.font=font(500,17);
  const sub=[s.region||'New Eden',s.sec!=null?secText(s.sec)+' sec':'',(ev.ended?new Date(+ev.ended*1000):new Date()).toISOString().slice(0,16).replace('T',' ')+' EVE'].filter(Boolean).join(' · ');
  g.fillText(fit(sub,W-pad*2),pad,146);
  const totalIsk=Math.max(0,+ev.isk||0),pilots=+ev.pilots||0,kills=+ev.kills||0;
  const kpis=[[trEn('Ущерб'),isk(totalIsk)+' ISK'],[trEn('Пилоты'),String(pilots)],[trEn('Киллы'),String(kills)],[trEn('Длительность'),durText(+ev.minutes||0)]];
  const kw=(W-pad*2-(kpis.length-1)*12)/kpis.length;
  kpis.forEach(([label,val],i)=>{
    const x=pad+i*(kw+12),y=176;
    g.fillStyle=panel2;g.fillRect(x,y,kw,76);
    g.strokeStyle=line;g.lineWidth=1;g.strokeRect(x+.5,y+.5,kw-1,75);
    g.fillStyle=dim;g.font=font(600,12,'ui-monospace, SFMono-Regular, monospace');g.fillText(label,x+14,y+25);
    g.fillStyle=fg;g.font=font(700,23);g.fillText(fit(val,kw-28),x+14,y+56);
  });
  let y=286;
  if(showSides.length){
    const totalSideIsk=showSides.reduce((a,x)=>a+Math.max(0,+x.isk_lost||0),0)||1;
    showSides.forEach((side,i)=>{
      const lost=Math.max(0,+side.isk_lost||0),eff=Math.max(0,Math.min(100,(totalSideIsk-lost)/totalSideIsk*100));
      const col=sideCols[i%sideCols.length];
      g.fillStyle=panel2;g.fillRect(pad,y,W-pad*2,92);
      g.fillStyle=col;g.fillRect(pad,y,4,92);
      g.fillStyle=fg;g.font=font(700,18);g.fillText(fit(side.name||trEn('Без альянса'),W-pad*2-180),pad+18,y+31);
      g.fillStyle=col;g.font=font(800,24,'ui-monospace, SFMono-Regular, monospace');g.textAlign='right';g.fillText(eff.toFixed(1)+'%',W-pad-16,y+33);g.textAlign='left';
      g.fillStyle=dim;g.font=font(500,15);
      const meta=`${trEn('Потери: ')}${+side.kills_lost||0} · ${isk(lost)} ISK   |   ${trEn('Уничтожено: ')}${isk(+side.isk_destroyed||0)} ISK   |   ${trEn('В бою: ')}${+side.ships_in_battle||0}`;
      g.fillText(fit(meta,W-pad*2-36),pad+18,y+57);
      const bw=W-pad*2-36,bx=pad+18,by=y+68;
      g.fillStyle=line;g.fillRect(bx,by,bw,7);
      g.fillStyle=col;g.fillRect(bx,by,bw*eff/100,7);
      y+=108;
    });
  }else{
    g.fillStyle=panel2;g.fillRect(pad,y,W-pad*2,92);
    g.fillStyle=dim;g.font=font(500,16);g.fillText(trEn('Стороны боя не определены — показаны общие данные.'),pad+18,y+50);
    y+=108;
  }
  y+=12;
  const sorted=kl.slice().sort((a,b)=>(+a.ts||0)-(+b.ts||0));
  const losses=sorted.slice().sort((a,b)=>(+b.isk||0)-(+a.isk||0)).slice(0,5);
  const topDmg=sides.flatMap(sd=>(sd.pilots||[]).map(p=>({name:p.name,side:sd.name,damage:+p.damage||0}))).sort((a,b)=>b.damage-a.damage).slice(0,5);
  const colW=(W-pad*2-28)/2;
  const drawList=(x,title,rows)=>{
    g.fillStyle=fg;g.font=font(700,16);g.fillText(title,x,y);
    g.strokeStyle=line;g.beginPath();g.moveTo(x,y+9);g.lineTo(x+colW,y+9);g.stroke();
    if(!rows.length){g.fillStyle=dim;g.font=font(500,14);g.fillText(trEn('нет данных'),x,y+34);return}
    rows.forEach((row,i)=>{
      const ry=y+34+i*32;
      g.fillStyle=fg;g.font=font(600,14);g.fillText(fit(row.left,colW*0.58),x,ry);
      g.fillStyle=dim;g.font=font(500,12,'ui-monospace, SFMono-Regular, monospace');g.textAlign='right';g.fillText(fit(row.right,colW*0.36),x+colW,ry);g.textAlign='left';
      g.strokeStyle=line;g.globalAlpha=.45;g.beginPath();g.moveTo(x,ry+12);g.lineTo(x+colW,ry+12);g.stroke();g.globalAlpha=1;
    });
  };
  drawList(pad,trEn('Самые дорогие потери'),losses.map(k=>({left:`${k.pilot||'—'} · ${k.ship_name||'—'}`,right:`${isk(+k.isk||0)} ISK`})));
  drawList(pad+colW+28,trEn('Топ по урону'),topDmg.map(p=>({left:`${p.name} · ${p.side||''}`,right:brNum(p.damage)})));
  const fy=H-54;
  g.strokeStyle=line;g.beginPath();g.moveTo(pad,fy-16);g.lineTo(W-pad,fy-16);g.stroke();
  g.fillStyle=dim;g.font=font(500,13,'ui-monospace, SFMono-Regular, monospace');
  g.fillText(`zkillboard.com/system/${sid}/`,pad,fy+4);
  g.textAlign='right';g.fillText(trEn('Сформировано Zames')+' · '+new Date().toISOString().slice(0,10),W-pad,fy+4);g.textAlign='left';
  const ext=mime==='image/jpeg'?'jpg':'png';
  const name=`battle-report-${sid}.${ext}`;
  const save=(blob,url)=>{
    const a=document.createElement('a');a.href=url||URL.createObjectURL(blob);a.download=name;
    document.body.appendChild(a);a.click();a.remove();
    if(!url) setTimeout(()=>URL.revokeObjectURL(a.href),1000);
    showToast((ext==='jpg'?'JPEG':'PNG')+' '+trEn('сохранён'));
  };
  if(cv.toBlob) cv.toBlob(blob=>{if(blob) save(blob);else{save(null,cv.toDataURL(mime,.92))}},mime,.92);
  else save(null,cv.toDataURL(mime,.92));
}
function battleReportUrl(id,kind){
  const u=new URL(location.href);
  u.searchParams.set('s',String(+id||0));
  u.searchParams.set('k',kind==='gang'?'gang':kind==='c'?'all':'fight');
  u.searchParams.set('cp','1');
  u.searchParams.set('br','1');
  u.searchParams.delete('share');
  u.searchParams.delete('login');
  return u.toString();
}
function openBattleReportTab(id,kind){
  const w=window.open(battleReportUrl(id,kind),'_blank');
  if(w) w.opener=null;
  else showToast(trEn('Не удалось открыть battle report'));
}
async function createCustomReport(){
  const title=prompt(trEn('Название отчёта?'))||'';
  if(!title.trim()) return;
  const notes=prompt(trEn('Заметки (необязательно):'))||'';
  try{
    const r=await fetch('/api/reports',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':(st.me&&st.me.csrf)||''},body:JSON.stringify({event:{title:title.trim(),notes:notes.trim()},kind:'c'})});
    const d=await r.json();
    if(d&&d.id){openBattleReportTab(d.id,'c');showToast('Отчёт создан');}
    else showToast('Не удалось создать отчёт');
  }catch(e){showToast('Ошибка создания отчёта')}
}
function findEventById(id,kind){
  id=+id||0;
  const list=kind==='c'?(st.camps||[]):kind==='g'?(st.gangs||[]):[...(st.active||[]),...(st.ended||[])];
  return list.find(o=>+o.system_id===id)||null;
}
function exportData(o,kind){
  const s=info(o.system_id);
  const base={exported_at:new Date().toISOString(),type:kind==='c'?'camp':kind==='g'?'gang':'fight',
    system:{id:+o.system_id||0,name:s.name,region:s.region||'',sec:s.sec??null},
    pilots:+o.pilots||0,kills:+o.kills||0,isk:+o.isk||0,
    alliances:eventAlliances(o),corps:eventCorps(o),ships:o.ships||{}};
  if(kind==='c'){
    Object.assign(base,{minutes:+o.minutes||0,ago:+o.ago||0,danger:+o.danger||0,hot:!!o.hot,
      victims_hour:o.victims_hour??null,attackers:o.attackers||[],victims:o.victims||[]});
  }else if(kind==='g'){
    Object.assign(base,{minutes:0,ago:+o.ago||0,trail:o.trail||[],trail_meta:o.trail_meta||[]});
  }else{
    Object.assign(base,{minutes:+o.minutes||0,ended:o.ended||null,bars:o.bars||[]});
  }
  return base;
}
function reportText(o,kind){
  const s=info(o.system_id),lines=[];
  const title=kind==='c'?'Кемп':kind==='g'?'Ганг':'Крупный бой';
  lines.push(`${title} · ${s.name} (${s.region||'New Eden'}) · ${secText(s.sec)}`);
  lines.push(`Пилоты: ${+o.pilots||0} · ${kind==='f'?'потери':'киллы'}: ${+o.kills||0} · ${isk(o.isk)} ISK`);
  if(kind==='c'){
    if(o.danger!=null) lines.push(`Опасность: ${dangerLabel(o.danger)} (${+o.danger||0})${o.hot?' · горячий кемп':''}`);
    if(o.victims_hour!=null) lines.push(`Жертв за час: ${+o.victims_hour||0}`);
    if(o.minutes>0) lines.push(`Удержание: ${durText(o.minutes)}`);
    const ships=topShipText((o.ships||{}).used,5);if(ships) lines.push(`Флот: ${ships}`);
    const al=rawAllies(o.alliances);if(al) lines.push(`Альянсы: ${al}`);
    lines.push('Жертвы:');
    for(const v of (o.victims||[]).slice(0,10)) lines.push(`  - ${v.ship||'?'} · ${v.name||'Пилот'}${v.alliance&&v.alliance!=='Без альянса'?' ('+v.alliance+')':''}${v.repeat?' [повтор]':''} · ${isk(v.isk)} ISK`);
  }else if(kind==='g'){
    const route=rawRoute(o.trail);if(route) lines.push(`Маршрут: ${route}`);
    const ships=topShipText((o.ships||{}).used,5);if(ships) lines.push(`Флот: ${ships}`);
    const al=rawAllies(o.alliances);if(al) lines.push(`Альянсы: ${al}`);
  }else{
    const ships=topShipText((o.ships||{}).lost,5);if(ships) lines.push(`Потери: ${ships}`);
    const al=rawAllies(o.alliances);if(al) lines.push(`Альянсы: ${al}`);
    for(const side of ((o.ships||{}).battle_sides||[]).slice(0,4)){
      lines.push(`  Сторона: ${side.name||'Без альянса'} · потери ${+side.kills_lost||0} · ${isk(side.isk_lost||0)} ISK`);
    }
  }
  lines.push(`zKillboard: ${zkUrl(o.system_id)}`);
  return trEn(lines.join('\n'));
}
function rawRoute(trail){
  const ids=(trail||[]).map(x=>+x).filter(x=>Number.isFinite(x)&&x>0);
  if(ids.length<2) return '';
  return ids.map(id=>info(id).name||String(id)).join(' → ');
}
function downloadJson(name,obj){
  try{
    const blob=new Blob([JSON.stringify(obj,null,2)],{type:'application/json'});
    const url=URL.createObjectURL(blob),a=document.createElement('a');
    a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    return true;
  }catch(e){return false}
}
async function exportEvent(id,kind,mode){
  const o=findEventById(id,kind);if(!o) return;
  const s=info(o.system_id),safe=String(s.name||id).replace(/[^\w.-]+/g,'_');
  if(mode==='json') showToast(downloadJson(`zames-${kind}-${safe}.json`,exportData(o,kind))?'JSON скачан':'Не удалось скачать JSON');
  else showToast(await copyText(reportText(o,kind))?'Отчёт скопирован в буфер':'Не удалось скопировать отчёт');
}
const killCache=new Map(),killBusy=new Set();
function killsHtml(items){
  if(!items||!items.length) return '<span class="kill-empty">За последние часы киллов нет.</span>';
  return items.map(k=>{
    const shipId=+k.ship_id||0,icon=shipId?`<img class="ship-ico" src="https://images.evetech.net/types/${shipId}/icon?size=32" width="22" height="22" loading="lazy" alt="" referrerpolicy="no-referrer">`:'<span class="ship-noimg">?</span>';
    const victim=[k.victim_alliance||'Без альянса',k.victim_corp||''].filter(Boolean).join(' · ');
    return `<a class="kill-row" href="${esc(k.url||'')}" target="_blank" rel="noopener noreferrer" title="Открыть килл на zKillboard">${icon}<span class="kill-main"><b>${esc(k.ship||'?')}</b><span class="kill-sub">${esc(victim)}</span></span><span class="kill-meta"><b>${isk(k.isk)} ISK</b><span>${+k.attacker_count||0} атак. · ${relAgo(k.age)}</span></span></a>`;
  }).join('');
}
function killsBlockHtml(id){
  id=+id||0;
  return `<div class="kill-feed" data-kills="${id}"><div class="kill-head"><b>Последние киллы системы</b><a href="${zkUrl(id)}" target="_blank" rel="noopener noreferrer">все на zKillboard ↗</a></div><div class="kill-body" data-kills-body><span class="kill-empty">Загружаю последние киллы…</span></div></div>`;
}
function loadKillsBlock(block){
  if(!block) return;
  const id=+block.dataset.kills||0,body=block.querySelector('[data-kills-body]');
  if(!id||!body) return;
  const apply=items=>document.querySelectorAll(`.kill-feed[data-kills="${id}"] [data-kills-body]`).forEach(b=>b.innerHTML=killsHtml(items));
  const c=killCache.get(id);
  if(c){apply(c.items);if(Date.now()-c.at<30000) return}
  if(killBusy.has(id)) return;
  if(!c) body.innerHTML='<span class="kill-empty">Загружаю последние киллы…</span>';
  killBusy.add(id);
  fetch('/api/system-kills?system='+encodeURIComponent(id),{cache:'no-store'})
    .then(r=>{if(!r.ok) throw new Error('kills '+r.status);return r.json()})
    .then(d=>{const items=Array.isArray(d.items)?d.items:[];killCache.set(id,{at:Date.now(),items});apply(items)})
    .catch(()=>{if(!c&&body.isConnected) body.innerHTML='<span class="kill-empty">Лента киллов недоступна.</span>'})
    .finally(()=>killBusy.delete(id));
}
function hydrateKills(root){if(!root||!root.querySelectorAll) return;root.querySelectorAll('.kill-feed[data-kills]').forEach(loadKillsBlock)}
function shipHtml(list){
  if(!list||!list.length) return '<span class="ship-empty">нет данных</span>';
  return list.map(t=>`<button type="button" class="ship-row" data-filter-ship="${esc(t.name)}" title="Показать события с кораблём ${esc(t.name)}"><img class="ship-ico" src="https://images.evetech.net/types/${+t.id}/icon?size=32" width="22" height="22" loading="lazy" alt="" referrerpolicy="no-referrer"><span class="ship-name" title="${esc(t.name)}">${esc(t.name)}</span><span class="ship-n">×${+t.n}</span></button>`).join('');
}
function battleReport(o){
  const sh=o.ships||{},lost=sh.lost||[],used=sh.used||[],sides=sh.battle_sides||[];
  const sum=list=>list.reduce((a,t)=>a+(+t.n||0),0);
  const lostTotal=Number.isFinite(sh.lost_total)?sh.lost_total:sum(lost);
  const usedTotal=Number.isFinite(sh.used_total)?sh.used_total:sum(used);
  const shipTitle=(label,list,total)=>`${label}${total!=null?' · '+total+' '+plural(total,'корабль','корабля','кораблей'):''}`;
  const corpName=(id,name)=>name||((st.names&&st.names[id])||String(id));
  const profileFor=id=>((st.alliance_profiles||{})[String(id)]||null);
  const sideHead=(side,idx,extra='')=>`<div class="br-bside-head"><span class="br-bside-name">Сторона ${idx+1} · ${brSideName(side)}</span>${extra}</div>`;
  const estNote=sides.length&&sides.some(s=>s.estimated)?'<p class="br-est-note" title="Сгруппировано по киллмейлам текущего боя, не по долгосрочной статистике">Стороны сгруппированы по киллмейлам текущего боя — состав определён <b>предположительно</b>.</p>':'';
  let sidesHtml='';
  if(sides.length){
    if(reportTab==='fleet'){
      sidesHtml=`<div class="br-battle">${sides.map((side,idx)=>{
        const su=side.ships_used||[],ut=Number.isFinite(side.used_total)?side.used_total:sum(su);
        const count=+su.reduce((a,t)=>a+(+t.n||0),0)||ut;
        return `<div class="br-bside" data-side="${idx%4}"><div class="br-bside-head"><span class="br-bside-title"><span class="br-side-badge">${idx+1}</span>Сторона ${idx+1}</span><span class="br-bside-num">в атаке: ${count} ${plural(count,'корабль','корабля','кораблей')}</span></div>${brAllianceChips(side,idx)}<div class="ship-title">${shipTitle('Флот в киллмейлах',su,ut)}</div><div class="ship-grid">${shipHtml(su)}</div></div>`;
      }).join('')}</div>`;
    }else if(reportTab==='losses'){
      sidesHtml=`<div class="br-battle">${sides.map((side,idx)=>{
        const sl=side.ships_lost||[],lt=Number.isFinite(side.lost_total)?side.lost_total:sum(sl),n=+side.kills_lost||0;
        return `<div class="br-bside" data-side="${idx%4}">${sideHead(side,idx,`<span class="br-bside-num">потеряно: ${n} ${plural(n,'корабль','корабля','кораблей')} · ${isk(side.isk_lost||0)} ISK</span>`)}<div class="ship-title">${shipTitle('Потери',sl,lt)}</div><div class="ship-grid">${shipHtml(sl)}</div></div>`;
      }).join('')}</div>`;
    }else if(reportTab==='corps'){
      sidesHtml=`<div class="br-corp-list">${sides.map((side,idx)=>{
        const corps=side.corps||[];
        const items=corps.length?corps.map(c=>brCorpLink(corpName(c.id,c.name),c.id,'br-corp-link')).join(''):'<span>корпуса не указаны в киллмейлах</span>';
        const profiles=(side.alliances||[]).map(a=>profileFor(a.id)).filter(Boolean);
        const profHtml=profiles.map(p=>{
          const meta=[];
          if(p.ticker) meta.push(`тикер ${esc(p.ticker)}`);
          if(p.dotlan&&p.dotlan.members!=null) meta.push(`участников ${+p.dotlan.members}`);
          else if(p.corporations&&p.corporations.length) meta.push(`корпораций ${p.corporations.length}`);
          if(p.dotlan&&p.dotlan.founded) meta.push(`основан ${esc(p.dotlan.founded)}`);
          const wars=(p.wars||[]).slice(0,4);
          const warsHtml=wars.length?`<ul>${wars.map(w=>`<li>${esc(w.date||'—')} · ${esc((w.aggressor&&w.aggressor.name)||'?')} → ${esc((w.defender&&w.defender.name)||'?')} <a href="https://evemaps.dotlan.net/war/${+w.id}" target="_blank" rel="noopener noreferrer">war ${+w.id}</a></li>`).join('')}</ul>`:'';
          const links=[p.dotlan_url?`<a href="${esc(p.dotlan_url)}" target="_blank" rel="noopener noreferrer">Dotlan</a>`:'',p.wars_url?`<a href="${esc(p.wars_url)}" target="_blank" rel="noopener noreferrer">войны Dotlan</a>`:''].filter(Boolean).join(' · ');
          return `<div class="br-profile"><b>${esc(p.name||('Альянс '+p.id))}</b>${meta.length?' · '+meta.join(' · '):''}${links?` · ${links}`:''}${warsHtml}</div>`;
        }).join('');
        return `<div class="br-corp-side" data-side="${idx%4}"><div class="br-corp-name"><span class="br-side-badge">${idx+1}</span><span>${brSideName(side)}</span></div><div class="br-corp-items">${items}</div>${profHtml}</div>`;
      }).join('')}</div>`;
    }else{
      const totalIsk=sides.reduce((a,s)=>a+Math.max(0,+s.isk_lost||0),0);
      const totalLosses=sides.reduce((a,s)=>a+Math.max(0,+s.kills_lost||0),0);
      sidesHtml=`<div class="br-analytics"><div class="br-ana-total"><span>Всего потерь: <b>${totalLosses}</b></span><span>Общий ущерб: <b>${isk(totalIsk)}</b> ISK</span></div>${sides.map((side,idx)=>{
        const lost=Math.max(0,+side.isk_lost||0),n=Math.max(0,+side.kills_lost||0);
        const eff=totalIsk>0?Math.max(0,Math.min(100,(totalIsk-lost)/totalIsk*100)):0;
        const share=totalIsk>0?lost/totalIsk*100:0;
        return `<div class="br-ana-row" data-side="${idx%4}"><div class="br-ana-head"><span class="br-ana-name">Сторона ${idx+1} · ${brSideName(side)}</span><span class="br-ana-eff">${eff.toFixed(1)}%</span></div><progress max="100" value="${eff.toFixed(1)}" aria-label="ISK-эффективность стороны ${idx+1}"></progress><div class="br-ana-nums"><span>Потери: <b>${n}</b> · <b>${isk(lost)}</b> ISK</span><span>Доля ущерба: <b>${share.toFixed(1)}%</b></span></div></div>`;
      }).join('')}<details class="br-note-fold"><summary>Как считается ISK-эффективность</summary><p class="br-note">ISK-эффективность — доля ущерба, нанесённого противнику, от общего ущерба боя. Расчёт по киллмейлам, поэтому стороны с малым числом потерь могут выглядеть выгоднее.</p></details></div>`;
    }
  }else{
    sidesHtml=`<div class="ships"><div class="ship-side lost"><div class="ship-title">${shipTitle('Потери',lost,lostTotal)}</div><div class="ship-grid">${shipHtml(lost)}</div></div><div class="ship-side used"><div class="ship-title">${shipTitle('Атака',used,usedTotal)}</div><div class="ship-grid">${shipHtml(used)}</div></div></div>`;
  }
  const tabs=`<div class="br-tabs" role="tablist" aria-label="Раздел отчёта">${[['fleet','Флот'],['losses','Потери'],['corps','Корпорации'],['analytics','Аналитика']].map(([k,l])=>`<button type="button" class="br-tab" role="tab" aria-selected="${reportTab===k}" data-br-tab="${k}">${l}</button>`).join('')}</div>`;
  const srRows=sides.map((side,idx)=>`<tr><td>${idx+1}</td><td>${esc(side.name||'')}</td><td>${side.estimated?'предположительно':'точно'}</td><td>${+side.kills_lost||0}</td><td>${Math.round(+side.isk_lost||0)}</td><td>${esc((side.corps||[]).map(c=>corpName(c.id,c.name)).join(', '))}</td></tr>`).join('');
  const sr=`<div class="sr-only"><table><caption>Стороны боя</caption><thead><tr><th>Сторона</th><th>Название</th><th>Группировка</th><th>Потери</th><th>ISK</th><th>Корпорации</th></tr></thead><tbody>${srRows}</tbody></table></div>`;
  return `<div class="br">${tabs}${estNote}${sidesHtml}${sr}<details class="br-note-fold"><summary>Как читать мини-отчёт</summary><p class="br-note">Мини-отчёт по сторонам: стороны и корпорации сгруппированы по данным киллмейлов текущего боя; флаг «предположительно» означает эвристическую группировку. Состав — корабли, замеченные в киллмейлах, а не полный ростер флота; потери — все погибшие корабли.</p></details></div>`;
}
function setReportTab(tab,refocus,where){
  if(!['fleet','losses','corps','analytics'].includes(tab)) return;
  reportTab=tab;
  panel();
  if(mapPopId!=null) renderMapPop();
  if(refocus){
    const root=where==='mapPop'?mapPop:where==='list'?document.querySelector('#list .card.is-open'):(mapPopId!=null?mapPop:document.querySelector('#list .card.is-open'));
    const el=root&&root.querySelector?root.querySelector(`.br-tab[data-br-tab="${tab}"]`):null;
    if(el) el.focus({preventScroll:true});
  }
}

/* ===== Battle report — отдельная страница (?br=1) ===== */
function brKind(){if(savedReportKind) return savedReportKind;const k=initialParams.k;return k==='all'?'c':k==='gang'?'g':'f';}
let brReplayTimer=null;
function zkEntity(kind,id,name,cls){
  const n=String(name||'—'),i=+id||0,c=cls?` class="${esc(cls)}"`:'';
  if(!(i>0)) return `<span${c}>${esc(n)}</span>`;
  return `<a${c} href="https://zkillboard.com/${kind}/${i}/" target="_blank" rel="noopener noreferrer" title="Открыть ${esc(n)} на zKillboard">${esc(n)}</a>`;
}
function brCharLink(name,id,cls){return zkEntity('character',id,name,cls||'br-pilot-name')}
function brCorpLink(name,id,cls){return zkEntity('corporation',id,name,cls||'br-link')}
function brAllianceLink(name,id,cls){return zkEntity('alliance',id,name,cls||'br-link')}
function brShipLink(name,id,cls){return zkEntity('ship',id,name,cls||'br-ship-link')}
function brShipIcon(id,size){
  const n=+id||0,s=+size||24;if(!n) return '';
  const m=s>32?64:32;
  return `<img class="ship-ico" src="https://images.evetech.net/types/${n}/icon?size=${m}" width="${s}" height="${s}" loading="lazy" decoding="async" alt="" referrerpolicy="no-referrer">`;
}
function brSideName(side){
  const list=((side&&side.alliances)||[]).filter(a=>+a.id);
  if(!list.length) return esc((side&&side.name)||'Без альянса');
  const shown=list.slice(0,6).map(a=>brAllianceLink(a.name,a.id,'br-side-link')).join('<span class="br-side-plus"> + </span>');
  return shown+(list.length>6?`<span class="br-side-plus"> + ещё ${list.length-6}</span>`:'');
}
function brLogoLink(kind,id,size,title){
  const img=brLogo(kind,id,size);if(!img) return '';
  const type=kind==='corporations'?'corporation':kind==='alliances'?'alliance':'character';
  return `<a class="br-logo-wrap" href="https://zkillboard.com/${type}/${+id}/" target="_blank" rel="noopener noreferrer" title="${esc(title||'')}">${img}</a>`;
}
function brKillRow(k){
  const fbName=k.final_blow&&k.final_blow!=='—'?k.final_blow:'';
  const fb=fbName?brCharLink(fbName,k.final_blow_id,'br-final-blow'):'<span class="br-final-blow">—</span>';
  const kill=+k.id?`<a class="br-killmail" href="https://zkillboard.com/kill/${+k.id}/" target="_blank" rel="noopener noreferrer">killmail</a>`:'';
  const role=k.role?'<span class="br-role">'+esc(k.role)+'</span>':'';
  return `<div class="br-kill-row"><span class="br-kill-time">${esc(brClock(k.ts))}</span>${brCharLink(k.pilot,k.pilot_id)}<span class="br-kill-ship">${brShipIcon(k.ship_id,22)}${brShipLink(k.ship_name||'—',k.ship_id,'br-ship-name br-ship-link')}${role}</span><span class="br-kill-isk">${isk(k.isk)} ISK</span><span class="br-fb"><span class="br-fb-label">final blow</span>${fb}</span>${kill}</div>`;
}
function brClock(ts){
  ts=+ts||0;if(!ts) return '—';
  const d=new Date(ts*1000);
  return String(d.getUTCHours()).padStart(2,'0')+':'+String(d.getUTCMinutes()).padStart(2,'0');
}
function brDur(sec){
  sec=Math.max(0,Math.round(+sec||0));
  if(sec<60) return sec+' с';
  if(sec<3600) return Math.round(sec/60)+' мин';
  const h=Math.floor(sec/3600),m=Math.round((sec%3600)/60);
  return h+' ч'+(m?' '+m+' мин':'');
}
function brSeries(o){
  const s=o.series;
  if(s&&Array.isArray(s.counts)&&s.counts.length) return {start:+s.start||0,end:+s.end||0,bucket:+s.bucket||60,counts:s.counts.map(v=>+v||0)};
  const counts=(o.bars||[]).map(v=>+v||0);
  const end=+(o.ended||0)||Math.floor(Date.now()/1000);
  return {start:end-counts.length*60,end,bucket:60,counts:counts.length?counts:[0]};
}
function brSides(o){return ((o.ships||{}).battle_sides)||[];}
function brShipTotal(list){return (list||[]).reduce((a,t)=>a+(+t.n||0),0);}
function brSideEff(sides,totalIsk,iskLost){
  return totalIsk>0?Math.max(0,Math.min(100,(totalIsk-Math.max(0,+iskLost||0))/totalIsk*100)):0;
}
function brLogo(kind,id,size){
  const n=+id||0;if(!n) return '';
  const d=26,m=(+size||d)>32?64:32;
  return `<img class="br-logo" src="https://images.evetech.net/${kind}/${n}/logo?size=${m}" width="${+size||d}" height="${+size||d}" loading="lazy" decoding="async" alt="" referrerpolicy="no-referrer">`;
}
function brAllianceChips(side,idx,limit=3){
  const list=((side&&side.alliances)||[]).filter(a=>+a.id);
  if(!list.length) return '';
  const shown=list.slice(0,limit),rest=list.slice(limit);
  const chip=a=>`<a class="br-side-al" href="https://zkillboard.com/alliance/${+a.id}/" target="_blank" rel="noopener noreferrer" title="${esc(a.name||'Альянс '+a.id)}">${esc(a.name||('Альянс '+a.id))}</a>`;
  const more=rest.length?`<button type="button" class="br-side-more" data-side="${idx}" aria-expanded="false">+${rest.length}</button>`:'';
  return `<div class="br-side-alliances"><span class="br-side-label">Альянсы</span><div class="br-side-list">${shown.map(chip).join('')}${more}<span class="br-side-rest">${rest.map(chip).join('')}</span></div></div>`;
}
document.addEventListener('click',e=>{
  const btn=e.target.closest('.br-side-more');
  if(!btn) return;
  const box=btn.closest('.br-bside');
  if(!box) return;
  const expanded=box.classList.toggle('is-expanded');
  btn.setAttribute('aria-expanded',expanded?'true':'false');
});
function brLogoRow(alliances){
  const list=(alliances||[]).filter(a=>+a.id).slice(0,8);
  if(!list.length) return '';
  return `<div class="br-logos">${list.map(a=>brLogoLink('alliances',a.id,32,a.name)).join('')}</div>`;
}
function brKpi(o){
  const sides=brSides(o),sh=o.ships||{};
  const shipsLost=Number.isFinite(sh.lost_total)?sh.lost_total:brShipTotal(sh.lost);
  const totalIsk=sides.length?sides.reduce((a,s)=>a+Math.max(0,+s.isk_lost||0),0):(+o.isk||0);
  const kpis=[['Ущерб',isk(totalIsk)+' ISK'],['Пилоты',String(+o.pilots||0)],['Киллы',String(+o.kills||0)]];
  if(shipsLost) kpis.push(['Уничтожено',shipsLost+' '+plural(shipsLost,'корабль','корабля','кораблей')]);
  if(+o.minutes>0) kpis.push(['Длительность',durText(+o.minutes)]);
  if(o.ended) kpis.push(['Завершён',relAgo(Date.now()/1000-(+o.ended||0))]);
  return `<div class="br-kpis">${kpis.map(([l,v])=>`<div class="br-kpi"><span>${esc(l)}</span><b>${esc(v)}</b></div>`).join('')}</div>`;
}
function brTimelineHtml(o){
  const ser=brSeries(o),counts=ser.counts,mx=Math.max(1,...counts);
  const total=counts.reduce((a,b)=>a+b,0),span=Math.max(1,ser.end-ser.start);
  const cols=counts.map((v,i)=>{
    const h=Math.max(3,Math.round(v/mx*100)),t=ser.start+i*ser.bucket;
    return `<div class="br-tl-col${v?' has':''}" title="${esc(brClock(t))} · ${v} ${plural(v,'килл','килла','киллов')}"><i data-h="${h}"></i></div>`;
  }).join('');
  const peak=counts.indexOf(mx),perMin=total/(span/60),axis=[];
  for(let i=0;i<=4;i++) axis.push(`<span>${esc(brClock(ser.start+span*i/4))}</span>`);
  return `<div class="br-timeline">
    <div class="br-tl-head"><span class="br-tl-title">Каденция киллов во времени</span><span class="br-tl-range">${esc(brClock(ser.start))} – ${esc(brClock(ser.end))} · ${esc(brDur(span))}</span></div>
    <div class="br-tl-chart" role="img" aria-label="Киллы по времени: ${counts.join(', ')}">${cols}</div>
    <div class="br-tl-axis" aria-hidden="true">${axis.join('')}</div>
    <div class="br-tl-foot"><span>Всего <b>${total}</b> ${plural(total,'килл','килла','киллов')}</span><span>Пик: <b>${+counts[peak]||0}</b> в ${esc(brClock(ser.start+peak*ser.bucket))}</span><span>Темп: <b>${perMin.toFixed(1)}</b> килл/мин</span></div>
  </div>`;
}
function brSummaryHtml(o){
  const sides=brSides(o),sh=o.ships||{};
  if(!sides.length) return `<div class="ships"><div class="ship-side lost"><div class="ship-title">Потери</div><div class="ship-grid">${shipHtml(sh.lost)}</div></div><div class="ship-side used"><div class="ship-title">Атака</div><div class="ship-grid">${shipHtml(sh.used)}</div></div></div>`;
  const totalIsk=sides.reduce((a,s)=>a+Math.max(0,+s.isk_lost||0),0);
  const totalLoss=sides.reduce((a,s)=>a+Math.max(0,+s.kills_lost||0),0);
  const totalUsed=sides.reduce((a,s)=>a+(Number.isFinite(s.used_total)?s.used_total:brShipTotal(s.ships_used)),0);
  const cards=sides.map((side,idx)=>{
    const lost=Math.max(0,+side.isk_lost||0),n=Math.max(0,+side.kills_lost||0);
    const eff=brSideEff(sides,totalIsk,lost),inflicted=Math.max(0,totalIsk-lost);
    const used=Number.isFinite(side.used_total)?side.used_total:brShipTotal(side.ships_used);
    const corps=(side.corps||[]).filter(c=>+c.id).slice(0,16);
    const cc=side.corp_counts||{};
    const corpsHtml=corps.length?corps.map(c=>`<div class="br-corp-row"><span class="br-corp-count">${+(cc[String(c.id)]||cc[c.id]||0)||0}</span>${brLogoLink('corporations',c.id,20,c.name)}${brCorpLink(c.name,c.id,'br-corp-row-name')}</div>`).join(''):'<div class="br-corp-empty">корпорации не указаны</div>';
    const pilots=(side.pilots_lost||[]).slice(0,30);
    const pilotsHtml=pilots.length?pilots.map(p=>`<div class="br-ship-row">${brLogoLink('corporations',p.corp_id,20,p.corp_name)}${brCharLink(p.name,p.id)}${brShipIcon(p.ship_id,24)}${brShipLink(p.ship_name||'',p.ship_id,'br-ship-name')}</div>`).join(''):'<div class="ship-empty">нет данных</div>';
    return `<article class="br-team" data-side="${idx%4}">
      <header class="br-team-head">
        <span class="br-team-badge">${idx+1}</span>
        <div class="br-team-id"><span class="br-team-name">${brSideName(side)}</span>${side.estimated?'<span class="br-est">предположительно</span>':''}</div>
        <span class="br-team-eff" title="ISK-эффективность">${eff.toFixed(1)}%</span>
      </header>
      ${brLogoRow(side.alliances)}
      <div class="br-team-metrics">
        <div class="br-metric"><span>Ущерб</span><b>${isk(lost)} ISK</b></div>
        <div class="br-metric"><span>Нанесено</span><b>${isk(inflicted)} ISK</b></div>
        <div class="br-metric"><span>Кораблей потеряно</span><b>${n}</b></div>
        <div class="br-metric"><span>Кораблей в бою</span><b>${used}</b></div>
      </div>
      <div class="br-eff-bar" role="img" aria-label="ISK-эффективность стороны ${idx+1}: ${eff.toFixed(1)}%"><i data-w="${eff.toFixed(1)}"></i></div>
      <div class="br-team-corps"><span class="br-corps-label">Корпорации</span><div class="br-corps-list br-corp-rows">${corpsHtml}</div></div>
      <div class="br-team-pilots"><span class="br-corps-label">Пилоты и корабли</span><div class="br-ship-rows">${pilotsHtml}</div></div>
    </article>`;
  }).join('');
  return `<div class="br-teams">${cards}</div>
    <div class="br-sum-totals"><span>Сторон: <b>${sides.length}</b></span><span>Всего потерь: <b>${totalLoss}</b></span><span>Кораблей в бою: <b>${totalUsed}</b></span><span>Общий ущерб: <b>${isk(totalIsk)}</b> ISK</span></div>`;
}
function brDamageHtml(o){
  const sides=brSides(o);
  if(!sides.length) return `<div class="ships"><div class="ship-side lost"><div class="ship-title">Потери</div><div class="ship-grid">${shipHtml((o.ships||{}).lost)}</div></div></div>`;
  const totalIsk=sides.reduce((a,s)=>a+Math.max(0,+s.isk_lost||0),0);
  const totalLoss=sides.reduce((a,s)=>a+Math.max(0,+s.kills_lost||0),0);
  const lossMap=new Map();
  for(const side of sides) for(const t of side.ships_lost||[]) lossMap.set(String(t.name||'?'),(lossMap.get(String(t.name||'?'))||0)+(+t.n||0));
  const topLosses=[...lossMap.entries()].sort((a,b)=>b[1]-a[1]).slice(0,5);
  const topLossesHtml=topLosses.length?`<div class="br-top-losses"><span class="br-corps-label">Топ потерь по кораблям</span>${topLosses.map(([name,n])=>`<div class="br-ship-row"><span class="br-ship-name" title="${esc(name)}">${esc(name)}</span><span class="br-ship-n">×${n}</span></div>`).join('')}</div>`:'';
  return `<div class="br-analytics"><div class="br-ana-total"><span>Всего потерь: <b>${totalLoss}</b></span><span>Общий ущерб: <b>${isk(totalIsk)}</b> ISK</span></div>${sides.map((side,idx)=>{
    const lost=Math.max(0,+side.isk_lost||0),n=Math.max(0,+side.kills_lost||0),eff=brSideEff(sides,totalIsk,lost);
    const share=totalIsk>0?lost/totalIsk*100:0;
    return `<div class="br-ana-row" data-side="${idx%4}"><div class="br-ana-head"><span class="br-ana-name"><span class="br-side-badge">${idx+1}</span>${brSideName(side)}</span><span class="br-ana-eff">${eff.toFixed(1)}%</span></div>${brLogoRow(side.alliances)}<div class="br-eff-bar" role="img" aria-label="ISK-эффективность стороны ${idx+1}: ${eff.toFixed(1)}%"><i data-w="${eff.toFixed(1)}"></i></div><div class="br-ana-nums"><span>Потери: <b>${n}</b> · <b>${isk(lost)}</b> ISK</span><span>Доля ущерба: <b>${share.toFixed(1)}%</b></span></div><div class="ship-grid br-ana-ships">${shipHtml(side.ships_lost)}</div></div>`;
  }).join('')}${topLossesHtml}</div>`;
}
function brComposeHtml(o){
  const sides=brSides(o),sh=o.ships||{};
  if(!sides.length) return `<div class="ships"><div class="ship-side used"><div class="ship-title">Атака</div><div class="ship-grid">${shipHtml(sh.used)}</div></div></div>`;
  return `<div class="br-battle">${sides.map((side,idx)=>{
    const su=side.ships_used||[],ut=Number.isFinite(side.used_total)?side.used_total:brShipTotal(su);
    return `<div class="br-bside" data-side="${idx%4}"><div class="br-bside-head"><span class="br-bside-name"><span class="br-side-badge">${idx+1}</span>${brSideName(side)}</span><span class="br-bside-num">в атаке: ${ut} ${plural(ut,'корабль','корабля','кораблей')}</span></div>${brLogoRow(side.alliances)}<div class="ship-title">Флот в киллмейлах · ${ut}</div><div class="ship-grid">${shipHtml(su)}</div></div>`;
  }).join('')}</div>`;
}
function brKillCompact(k){
  if(!k) return '<span class="br-dim">нет данных</span>';
  const kill=+k.id?` <a class="br-killmail" href="https://zkillboard.com/kill/${+k.id}/" target="_blank" rel="noopener noreferrer">killmail</a>`:'';
  return `<div class="br-moment-kill"><span class="br-kill-time">${esc(brClock(k.ts))}</span>${brCharLink(k.pilot,k.pilot_id)}<span class="br-kill-ship">${brShipIcon(k.ship_id,22)}${brShipLink(k.ship_name||'—',k.ship_id,'br-ship-name br-ship-link')}</span><span class="br-kill-isk">${isk(k.isk)} ISK</span>${kill}</div>`;
}
function brMiniBars(labels,values){
  const mx=Math.max(1,...values);
  return `<div class="br-mini-bars" role="img" aria-label="${esc(labels.join(', '))}">${values.map((v,i)=>`<span class="br-mini-col" title="${esc(labels[i])}: ${v}"><i data-h="${Math.max(3,Math.round(v/mx*100))}"></i></span>`).join('')}</div><div class="br-chart-axis" aria-hidden="true"><span>${esc(labels[0]||'')}</span><span>${esc(labels[labels.length-1]||'')}</span></div>`;
}
function brSumBarRow(label,value,width,extra){
  return `<div class="br-line"><span class="br-line-main">${label}</span>${extra||''}<span class="br-bar" aria-hidden="true"><i data-w="${Math.max(0,Math.min(100,+width||0)).toFixed(1)}"></i></span><span class="br-line-num">${esc(value)}</span></div>`;
}
function buildSummaryTab(ev,sides,kl){
  const o=ev||{},sh=o.ships||{},sorted=kl.slice().sort((a,b)=>(+a.ts||0)-(+b.ts||0));
  const minutes=+o.minutes||(sorted.length>1?Math.max(1,Math.round((+sorted[sorted.length-1].ts-+sorted[0].ts)/60)):0);
  const totalIsk=sides.length?sides.reduce((a,s)=>a+Math.max(0,+s.isk_lost||0),0):(+o.isk||0);
  const shipsLost=Number.isFinite(sh.lost_total)?sh.lost_total:(sides.length?sides.reduce((a,s)=>a+Math.max(0,+s.kills_lost||0),0):Math.max(sorted.length,+o.kills||0));
  const killCount=+o.kills||sorted.length;
  const pilotSet=new Set();
  for(const s of sides) for(const p of [...(s.pilots||[]),...(s.pilots_lost||[]),...(s.pilots_attacked||[])]) if(p&&(p.id||p.name)) pilotSet.add(String(p.id||p.name));
  for(const k of kl){if(k.pilot) pilotSet.add('p:'+(k.pilot_id||k.pilot));if(k.final_blow) pilotSet.add('f:'+(k.final_blow_id||k.final_blow));}
  const pilots=Math.max(+o.pilots||0,pilotSet.size);
  let caps=0;
  for(const s of sides) for(const list of [s.ships_used,s.ships_lost]) for(const t of list||[]) if(roleOf(t.name,t.role)==='Капиталы') caps+=+t.n||0;
  if(!caps) for(const k of kl) if(roleOf(k.ship_name,k.ship_role||k.role)==='Капиталы') caps++;
  const mins=Math.max(1,Math.round(minutes||1));
  const rate=killCount/mins;
  const kpis=[
    ['Длительность',minutes?durText(minutes*60):'—'],
    ['Киллы',String(killCount)],
    ['Пилоты',String(pilots)],
    ['Кораблей потеряно',String(shipsLost)],
    ['Ущерб',isk(totalIsk)+' ISK'],
    ['Стороны',String(sides.length)],
    ['Капиталы',String(caps)],
    ['Темп, килл/мин',rate.toFixed(1)]
  ];
  const kpiHtml=`<section class="br-card"><h4>Обзор боя</h4><div class="br-kpis">${kpis.map(([l,v])=>`<div class="br-kpi"><span>${esc(l)}</span><b>${esc(v)}</b></div>`).join('')}</div></section>`;
  const byMin={};
  for(const k of sorted){const m=brClock(k.ts).slice(0,5);byMin[m]=(byMin[m]||0)+1;}
  const mKeys=Object.keys(byMin);
  const peakKey=mKeys.slice().sort((a,b)=>byMin[b]-byMin[a])[0]||'';
  const peakVal=peakKey?byMin[peakKey]:0;
  let cum=0;const cumVals=sorted.map(k=>{cum+=+k.isk||0;return cum;});
  const n=sorted.length,W=600,H=120,maxC=Math.max(1,...cumVals);
  const xy=cumVals.map((v,i)=>`${n>1?Math.round(i/(n-1)*W):Math.round(W/2)},${Math.round(H-6-(v/maxC)*(H-12))}`);
  const area=n?`${xy[0].split(',')[0]},${H} ${xy.join(' ')} ${xy[n-1].split(',')[0]},${H}`:`0,${H} ${W},${H}`;
  const cumChart=`<section class="br-card br-chart"><h4>Накопленные потери ISK</h4>${n?`<div class="br-chart-meta"><span class="br-chart-max">макс: <b>${esc(isk(maxC))}</b> ISK</span><span class="br-legend"><span class="br-legend-item"><i class="br-legend-dot br-svg-line-0"></i>Потери ISK</span></span></div><svg class="br-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Накопленные потери ISK"><polygon class="br-svg-area" points="${area}"/><polyline class="br-svg-line br-svg-line-0" points="${xy.join(' ')}" fill="none" stroke-width="2" vector-effect="non-scaling-stroke"/>${[0,.25,.5,.75,1].map(t=>`<line x1="0" y1="${Math.round(H*t)}" x2="${W}" y2="${Math.round(H*t)}" class="br-svg-grid" vector-effect="non-scaling-stroke"/>`).join('')}</svg><div class="br-chart-axis" aria-hidden="true"><span>${esc(brClock(sorted[0].ts))}</span><span>${esc(brClock(sorted[n-1].ts))}</span></div>`:'<div class="br-empty">нет данных</div>'}</section>`;
  const minChart=`<section class="br-card br-chart"><h4>Потери по минутам</h4>${mKeys.length?`${brMiniBars(mKeys,mKeys.map(m=>byMin[m]))}<div class="br-tl-foot"><span>Всего <b>${killCount}</b></span><span>Пик: <b>${peakVal}</b> в ${esc(peakKey||'—')}</span><span>Темп: <b>${rate.toFixed(1)}</b> килл/мин</span></div>`:'<div class="br-empty">нет данных</div>'}</section>`;
  const byRole={};
  for(const s of sides) for(const p of (s.pilots||[])){const r=roleOf(p.ship_name,p.role);byRole[r]=(byRole[r]||0)+(+p.damage||0);}
  const roleRows=Object.entries(byRole).filter(([,v])=>v>0).sort((a,b)=>b[1]-a[1]).slice(0,7);
  const roleMax=Math.max(1,...roleRows.map(r=>r[1]));
  const roleChart=`<section class="br-card br-chart"><h4>Урон по ролям</h4>${roleRows.length?`<div class="br-list">${roleRows.map(([r,v])=>brSumBarRow(esc(r),brNum(v)+' ISK',v/roleMax*100)).join('')}</div>`:'<div class="br-empty">нет данных</div>'}</section>`;
  const sideShares=sides.map((s,idx)=>({idx,side:s,lost:Math.max(0,+s.isk_lost||0),share:totalIsk>0?Math.max(0,+s.isk_lost||0)/totalIsk*100:0}));
  const shareChart=`<section class="br-card br-chart"><h4>Доля ущерба сторон</h4>${sideShares.length?`<div class="br-list">${sideShares.map(x=>`<div class="br-line br-side-share" data-side="${x.idx%4}"><span class="br-line-main"><span class="br-side-badge">${x.idx+1}</span> ${brSideName(x.side)}</span><span class="br-bar" aria-hidden="true"><i data-w="${x.share.toFixed(1)}"></i></span><span class="br-line-num">${x.share.toFixed(1)}%</span></div>`).join('')}</div>`:'<div class="br-empty">нет данных</div>'}</section>`;
  const charts=`<div class="br-summary-charts">${cumChart}${minChart}${shareChart}${roleChart}</div>`;
  const sideCards=sides.map((side,idx)=>{
    const lost=Math.max(0,+side.isk_lost||0),n=Math.max(0,+side.kills_lost||0),eff=brSideEff(sides,totalIsk,lost),inflicted=Math.max(0,totalIsk-lost);
    const used=Number.isFinite(side.used_total)?side.used_total:brShipTotal(side.ships_used);
    const share=totalIsk>0?lost/totalIsk*100:0;
    const pset=new Set();
    for(const p of [...(side.pilots||[]),...(side.pilots_lost||[]),...(side.pilots_attacked||[])]) if(p&&(p.id||p.name)) pset.add(String(p.id||p.name));
    const corps=(side.corps||[]).filter(c=>+c.id).map(c=>({id:c.id,name:c.name,n:+(side.corp_counts||{})[String(c.id)]||+(side.corp_counts||{})[c.id]||0})).sort((a,b)=>b.n-a.n).slice(0,5);
    const corpsHtml=corps.length?`<div class="br-side-sum-corps">${corps.map(c=>`<span class="br-side-sum-corp">${brLogoLink('corporations',c.id,18,c.name)}${brCorpLink(c.name,c.id,'br-side-sum-corp-name')}${c.n?`<b>×${c.n}</b>`:''}</span>`).join('')}</div>`:'';
    return `<article class="br-side-sum" data-side="${idx%4}">
      <header class="br-side-sum-head"><span class="br-team-badge">${idx+1}</span><div class="br-team-id"><span class="br-team-name">${brSideName(side)}</span>${side.estimated?'<span class="br-est">предположительно</span>':''}</div><span class="br-team-eff" title="ISK-эффективность">${eff.toFixed(1)}%</span></header>
      ${brLogoRow(side.alliances)}
      <div class="br-side-sum-grid">
        <div><span>Пилоты</span><b>${pset.size||(side.pilots_lost||[]).length||0}</b></div>
        <div><span>Кораблей в бою</span><b>${used}</b></div>
        <div><span>Потеряно</span><b>${n}</b></div>
        <div><span>Потеряно ISK</span><b>${isk(lost)}</b></div>
        <div><span>Нанесено</span><b>${isk(inflicted)}</b></div>
        <div><span>Доля ущерба</span><b>${share.toFixed(1)}%</b></div>
      </div>
      <div class="br-eff-bar" role="img" aria-label="ISK-эффективность стороны ${idx+1}: ${eff.toFixed(1)}%"><i data-w="${eff.toFixed(1)}"></i></div>
      ${corpsHtml}
    </article>`;
  }).join('');
  const sidesCard=`<section class="br-card"><h4>Стороны боя</h4>${sides.length?`<div class="br-side-sums">${sideCards}</div>`:'<div class="br-empty">нет данных</div>'}</section>`;
  const losses=sorted.slice().sort((a,b)=>(+b.isk||0)-(+a.isk||0)).slice(0,5);
  const first=sorted[0],last=sorted[sorted.length-1],cost=losses[0];
  const fb=last&&last.final_blow&&last.final_blow!=='—'?last:null;
  const moments=`<section class="br-card"><h4>Ключевые моменты</h4><div class="br-moments">
    <div class="br-moment"><span class="br-moment-label">Первая потеря</span>${brKillCompact(first)}</div>
    <div class="br-moment"><span class="br-moment-label">Самая дорогая потеря</span>${brKillCompact(cost)}</div>
    <div class="br-moment"><span class="br-moment-label">Последняя потеря</span>${brKillCompact(last)}${fb?`<div class="br-moment-fb"><b>Финальный удар</b> ${brCharLink(fb.final_blow,fb.final_blow_id,'br-final-blow')} → ${brCharLink(fb.pilot,fb.pilot_id,'br-fb-link')} · ${esc(fb.ship_name||'—')}</div>`:''}</div>
    <div class="br-moment"><span class="br-moment-label">Пик активности</span><div class="br-moment-kill"><span class="br-kill-time">${esc(peakKey||'—')}</span><span>${peakVal} ${plural(peakVal,'килл','килла','киллов')}</span></div></div>
  </div></section>`;
  const topDamage=sides.flatMap(s=>(s.pilots||[]).map(p=>({id:p.id,name:p.name,damage:p.damage||0,side:s.name}))).sort((a,b)=>(b.damage||0)-(a.damage||0)).slice(0,7);
  const maxDmg=Math.max(1,...topDamage.map(x=>+x.damage||0));
  const topDamageHtml=`<section class="br-card"><h4>Топ по урону</h4>${topDamage.length?`<div class="br-list">${topDamage.map(p=>brSumBarRow(brCharLink(p.name,p.id),brNum(p.damage||0),((+p.damage||0)/maxDmg*100),`<span class="br-line-side">${esc(p.side||'')}</span>`)).join('')}</div>`:'<div class="br-empty">нет данных</div>'}</section>`;
  const lossMap=new Map();
  for(const side of sides) for(const t of side.ships_lost||[]){const key=String(t.id||t.name||'?');const cur=lossMap.get(key)||{name:t.name||'—',id:t.id||0,n:0};cur.n+=+t.n||0;lossMap.set(key,cur)}
  if(!lossMap.size) for(const k of kl){const key=String(k.ship_id||k.ship_name||'?');const cur=lossMap.get(key)||{name:k.ship_name||'—',id:k.ship_id||0,n:0};cur.n+=1;lossMap.set(key,cur)}
  const topLosses=[...lossMap.values()].sort((a,b)=>b.n-a.n).slice(0,7);
  const maxLoss=Math.max(1,...topLosses.map(x=>x.n));
  const topLossHtml=`<section class="br-card"><h4>Топ потерь по кораблям</h4>${topLosses.length?`<div class="br-list">${topLosses.map(t=>`<div class="br-line"><span class="br-line-main br-cell-ship">${brShipIcon(t.id,22)}<span class="br-cell-ship-name">${esc(t.name)}</span></span><span class="br-bar" aria-hidden="true"><i data-w="${(t.n/maxLoss*100).toFixed(1)}"></i></span><span class="br-line-num">×${t.n}</span></div>`).join('')}</div>`:'<div class="br-empty">нет данных</div>'}</section>`;
  const lossesHtml=`<section class="br-card"><h4>Самые дорогие потери</h4>${losses.length?`<div class="br-list">${losses.map(brKillCompact).join('')}</div>`:'<div class="br-empty">нет данных</div>'}</section>`;
  const allySeen=new Set(),allyHtml=[];
  for(const s of sides) for(const a of (s.alliances||[]).filter(a=>+a.id)){
    if(allySeen.has(+a.id)) continue;allySeen.add(+a.id);
    allyHtml.push(`<span class="br-side-sum-corp">${brLogoLink('alliances',a.id,18,a.name)}<a class="br-killmail" href="https://zkillboard.com/alliance/${+a.id}/" target="_blank" rel="noopener noreferrer">${esc(a.name||('Альянс '+a.id))}</a></span>`);
  }
  const corpSeen=new Set(),corpHtml=[];
  for(const s of sides) for(const c of (s.corps||[]).filter(c=>+c.id)){
    if(corpSeen.has(+c.id)) continue;corpSeen.add(+c.id);
    const n=+(s.corp_counts||{})[String(c.id)]||0;
    corpHtml.push(`<span class="br-side-sum-corp">${brLogoLink('corporations',c.id,18,c.name)}${brCorpLink(c.name,c.id,'br-side-sum-corp-name')}${n?`<b>×${n}</b>`:''}</span>`);
  }
  const diplo=`<section class="br-card"><h4>Альянсы и корпорации</h4>${allyHtml.length||corpHtml.length?`${allyHtml.length?`<div class="br-corp-label">Альянсы</div><div class="br-side-sum-corps">${allyHtml.slice(0,12).join('')}</div>`:''}${corpHtml.length?`<div class="br-corp-label">Топ корпораций</div><div class="br-side-sum-corps">${corpHtml.slice(0,10).join('')}</div>`:''}`:'<div class="br-empty">нет данных</div>'}</section>`;
  return `<div class="br-summary-tab">${kpiHtml}${charts}${sidesCard}<div class="br-summary-grid">${moments}${topDamageHtml}${topLossHtml}${lossesHtml}${diplo}</div></div>`;
}
function buildDamageTab(sides){
  const rows=sides.flatMap(s=>(s.pilots||[]).map(p=>({side:s.name,id:p.id,name:p.name,ship_id:p.ship_id,ship:p.ship_name,damage:p.damage||0})));
  rows.sort((a,b)=>(b.damage||0)-(a.damage||0));
  const byShip={},shipIds={};
  for(const r of rows){const k=r.ship||'—';byShip[k]=(byShip[k]||0)+(+r.damage||0);if(r.ship_id&&!shipIds[k]) shipIds[k]=r.ship_id;}
  const shipRows=Object.entries(byShip).sort((a,b)=>b[1]-a[1]); const dmgRows=rows.filter(r=>+r.damage>0),zeroRows=rows.filter(r=>!(+r.damage>0)); const dmgTable=list=>`<div class="br-table"><div class="br-trow br-trow--dmg br-trow-head" aria-hidden="true"><span>Пилот</span><span>Корабль</span><span class="br-cell-num">Урон</span><span>Сторона</span></div>${list.map(r=>`<div class="br-trow br-trow--dmg"><span class="br-cell-main">${brCharLink(r.name,r.id,'br-cell-link')}</span><span class="br-cell-sub">${brShipLink(r.ship||'—',r.ship_id,'br-cell-link')}</span><span class="br-cell-num">${brNum(r.damage)}</span><span class="br-cell-side">${esc(r.side||'—')}</span></div>`).join('')}</div>`;
  return `<div class="br-damage-tab"><section class="br-card"><h4>Пилоты по нанесённому урону <span class="br-count">${rows.length}</span></h4>${dmgRows.length?dmgTable(dmgRows):'<div class="br-empty">нет данных</div>'}${zeroRows.length?`<details class="br-fold"><summary>Пилоты без урона (${zeroRows.length})</summary>${dmgTable(zeroRows)}</details>`:''}</section>
  <section class="br-card"><h4>Типы кораблей по урону</h4>${shipRows.length?`<div class="br-table"><div class="br-trow br-trow--ship br-trow-head" aria-hidden="true"><span>Корабль</span><span class="br-cell-num">Урон</span></div>${shipRows.map(([n,v])=>`<div class="br-trow br-trow--ship"><span class="br-cell-main br-cell-ship">${brShipIcon(shipIds[n],22)}<span class="br-cell-ship-name">${esc(n)}</span></span><span class="br-cell-num">${brNum(v)}</span></div>`).join('')}</div>`:'<div class="br-empty">нет данных</div>'}</section></div>`;
}
function roleOf(name,role){
  if(role) return role;
  const n=(name||'').toLowerCase();
  if(/logistic|scimitar|basilisk|guardian|oneiros/.test(n)) return 'Логистика';
  if(/interdictor|sabre|flycatcher|heretic|eris/.test(n)) return 'Интердикторы';
  if(/ewar|kitsune|griffin|mauler|blackbird|celebrity|arazu|lachesis/.test(n)) return 'EWAR';
  if(/booster|command|claymore|vulture|sleipnir|absolution/.test(n)) return 'Бустеры';
  if(/capital|dread|carrier|titan|fax|rorqual|supercarrier/i.test(n)) return 'Капиталы';
  if(/tackle|point|scram|interceptor|crow|malediction|claw|raptor/.test(n)) return 'Такл';
  return 'Прочее';
}
function buildCompTab(sides){
  if(!sides.length) return '<div class="br-empty">нет данных</div>'; return '<div class="br-battle">'+sides.map((s,idx)=>{
    const byRole={};
    for(const sh of (s.ships_used||[])){const r=roleOf(sh.name,sh.role);const g=byRole[r]||(byRole[r]={});const cur=g[sh.name]||(g[sh.name]={n:0,id:0});cur.n+=+sh.n||0;if(sh.id&&!cur.id) cur.id=sh.id;}
    const groups=Object.entries(byRole).map(([r,sh])=>({role:r,ships:Object.entries(sh),n:Object.values(sh).reduce((a,b)=>a+b.n,0)})).sort((a,b)=>b.n-a.n); const total=groups.reduce((a,g)=>a+g.n,0); const rowsHtml=groups.map(g=>`<div class="br-comp-row"><span class="br-comp-role">${esc(g.role)} <b>${g.n}</b></span><span class="br-chips">${g.ships.map(([n,o])=>`<span class="br-chip">${brShipIcon(o.id,22)}<span class="br-chip-name" title="${esc(n)}">${esc(n)}</span><b class="br-chip-n">×${o.n}</b></span>`).join('')}</span></div>`).join('');
    return `<article class="br-bside" data-side="${idx%4}"><div class="br-bside-head"><span class="br-bside-name"><span class="br-side-badge">${idx+1}</span>${brSideName(s)}</span><span class="br-bside-num">${total} ${plural(total,'корабль','корабля','кораблей')}</span></div>${brLogoRow(s.alliances)}${rowsHtml||'<div class="br-empty">нет данных</div>'}</article>`;
  }).join('')+'</div>';
}
function brNum(v){return Math.round(+v||0).toLocaleString('ru-RU')} function brChartBlock(title,labels,series,tableRows,note,fmt){
  const n=labels.length;
  const f=fmt||brNum; const table=`<details class="br-chart-table br-fold"><summary>Таблица данных</summary><div class="br-table-wrap"><table class="br-data"><thead><tr><th>${esc(note||'Точка')}</th>${series.map(s=>`<th>${esc(s.name)}</th>`).join('')}</tr></thead><tbody>${tableRows}</tbody></table></div></details>`;
  if(n<5) return `<section class="br-card br-chart"><h4>${esc(title)}</h4><p class="br-note-inline">Точек меньше 5 — показана таблица.</p>${table}</section>`;
  const W=600,H=140,max=Math.max(1,...series.flatMap(s=>s.values));
  const px=i=>n>1?Math.round(i/(n-1)*W):0, py=v=>Math.round(H-(v/max)*H);
  const lines=series.map((s,si)=>`<polyline class="br-svg-line br-svg-line-${si%4}" points="${s.values.map((v,i)=>px(i)+','+py(v)).join(' ')}" fill="none" stroke-width="2" vector-effect="non-scaling-stroke"/>`).join('');
  const legend=series.map((s,si)=>`<span class="br-legend-item"><i class="br-legend-dot br-svg-line-${si%4}"></i>${esc(s.name)}</span>`).join('');
  return `<section class="br-card br-chart"><h4>${esc(title)}</h4><div class="br-chart-meta"><span class="br-chart-max">макс: <b>${esc(f(max))}</b></span><span class="br-legend">${legend}</span></div><svg class="br-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(title)}: ${esc(labels[0])} – ${esc(labels[n-1])}">${[0,.25,.5,.75,1].map(t=>`<line x1="0" y1="${Math.round(H*t)}" x2="${W}" y2="${Math.round(H*t)}" class="br-svg-grid" vector-effect="non-scaling-stroke"/>`).join('')}${lines}</svg><div class="br-chart-axis" aria-hidden="true"><span>${esc(labels[0])}</span><span>${esc(labels[n-1])}</span></div>${table}</section>`;
}
function buildChartsTab(ev,kl,sides){
  const sorted=kl.slice().sort((a,b)=>(+a.ts||0)-(+b.ts||0));
  const labels=sorted.map(k=>brClock(k.ts));
  let cum=0;const cumVals=sorted.map(k=>{cum+=+k.isk||0;return cum;});
  const lossesTable=sorted.map((k,i)=>`<tr><td>${esc(labels[i])}</td><td>${cumVals[i]}</td></tr>`).join('');
  const cumChart=brChartBlock('Накопленные потери ISK',labels,[{name:'Потери ISK',values:cumVals}],lossesTable,'Время',isk);
  const seen=new Set();const seenVals=sorted.map(k=>{if(k.pilot)seen.add(k.pilot);return seen.size;});
  const seenTable=sorted.map((k,i)=>`<tr><td>${esc(labels[i])}</td><td>${seenVals[i]}</td></tr>`).join('');
  const seenChart=brChartBlock('Пилоты, замеченные к каждой минуте',labels,[{name:'Замечено пилотов',values:seenVals}],seenTable,'Время');
  const byMin={};for(const k of sorted){const m=brClock(k.ts).slice(0,5);byMin[m]=(byMin[m]||0)+1;}
  const mKeys=Object.keys(byMin);const mChart=brChartBlock('Киллы по минутам',mKeys,[{name:'Киллы',values:mKeys.map(m=>byMin[m])}],mKeys.map(m=>`<tr><td>${esc(m)}</td><td>${byMin[m]}</td></tr>`).join(''),'Минута');
  const byRole={};for(const s of sides) for(const p of (s.pilots||[])){const r=roleOf(p.ship_name,p.role);byRole[r]=(byRole[r]||0)+(+p.damage||0);}
  const rKeys=Object.keys(byRole);const rChart=brChartBlock('Урон по ролям кораблей',rKeys,[{name:'Урон',values:rKeys.map(r=>byRole[r])}],rKeys.map(r=>`<tr><td>${esc(r)}</td><td>${byRole[r]}</td></tr>`).join(''),'Роль');
  return `<p class="br-note-inline">Пилоты, замеченные к каждой минуте — это не число пилотов на гриде.</p>${cumChart}${seenChart}${mChart}${rChart}`;
}
function brForecastKey(sid){return 'br_forecast_'+sid}
function brForecastLoad(sid){
  try{const raw=JSON.parse(localStorage.getItem(brForecastKey(sid))||'[]');return Array.isArray(raw)?raw.filter(x=>x&&typeof x==='object'):[]}catch(e){return []}
}
function brForecastCheck(ev){
  const fc=ev&&ev.forecast;if(!fc) return {seen:[],ok:0};
  const now=Date.now(),list=brForecastLoad(ev.system_id);
  let changed=false;
  for(const it of list){
    if(it&&!it.actual&&it.ts&&now-(+it.ts)>=10*60*1000&&now-(+it.ts)<=180*60*1000){
      it.actual=fc.level;it.actual_ts=now;it.ok=it.level===fc.level;changed=true;
    }
  }
  if(changed){try{localStorage.setItem(brForecastKey(ev.system_id),JSON.stringify(list))}catch(e){}}
  const seen=list.filter(x=>x&&x.actual);
  return {seen,ok:seen.filter(x=>x.ok).length};
}
function brForecastSave(ev){
  const fc=ev&&ev.forecast;if(!fc) return;
  const now=Date.now(),list=brForecastLoad(ev.system_id);
  const last=list[list.length-1];
  if(!last||last.level!==fc.level||now-(+last.ts||0)>=10*60*1000){
    list.push({ts:now,level:fc.level,label:fc.label});
    while(list.length>12) list.shift();
    try{localStorage.setItem(brForecastKey(ev.system_id),JSON.stringify(list))}catch(e){}
  }
}
function buildForecastHtml(ev){
  const fc=ev&&ev.forecast;
  if(!fc||!Array.isArray(fc.factors)) return '<section class="br-card"><h4>Риск повторной встречи (оценка)</h4><div class="br-empty">нет данных</div></section>';
  const levels={high:'высокий',medium:'средний',low:'низкий'};
  const res=brForecastCheck(ev);
  const factors=fc.factors.map(f=>`<div class="br-factor${f.on?' is-on':''}"><span class="br-factor-name">${esc(f.label)}</span><b class="br-factor-val">${esc(f.value)}</b></div>`).join('');
  const hist=res.seen.slice(-5).reverse().map(h=>{
    const when=new Date(+h.ts).toISOString().slice(5,16).replace('T',' ');
    return `<div class="br-forecast-hist"><span>${esc(when)} EVE</span><span>прогноз: ${esc(levels[h.level]||h.level||'—')}</span><span>факт: ${esc(levels[h.actual]||h.actual||'—')}</span><b class="${h.ok?'br-fc-ok':'br-fc-miss'}">${h.ok?'сбылся':'не сбылся'}</b></div>`;
  }).join('');
  const acc=res.seen.length?`Сбылось ${res.ok} из ${res.seen.length}.`:'Проверок пока нет: прогноз сверяется через 10 минут после записи.';
  brForecastSave(ev);
  return `<section class="br-card"><h4>Риск повторной встречи (оценка)</h4>
  <p class="br-risk br-risk-${esc(fc.level||'low')}">Уровень риска: <b>${esc(levels[fc.level]||fc.label||'—')}</b>. Это оценка по факторам, не вероятность.</p>
  <div class="br-factors">${factors}</div>
  <p class="br-chart-note">Проверка точности: ${esc(acc)}</p>
  ${hist?`<div class="br-forecast-hist-list">${hist}</div>`:''}</section>`;
}
function buildBriefingTab(ev,sides,kl){
  const enemy=sides.slice().sort((a,b)=>(+b.isk_destroyed||0)-(+a.isk_destroyed||0))[0]||{};
  const weaponPilots=[...(enemy.pilots_attacked||[]),...(enemy.pilots||[])];
  const weapons=[...new Set(weaponPilots.map(p=>p.weapon_name||((st.names&&st.names[p.weapon])||p.weapon)).filter(Boolean))];
  const caps=(enemy.ships_used||[]).filter(s=>(s.role||roleOf(s.name))==='Капиталы');
  const dicts=(enemy.ships_used||[]).filter(s=>(s.role||roleOf(s.name))==='Интердикторы');
  const byRole={};
  for(const sh of (enemy.ships_used||[])){const r=roleOf(sh.name,sh.role);byRole[r]=(byRole[r]||0)+sh.n;}
  const firstLosses=kl.slice(0,5);
  const firstRoles={};for(const k of firstLosses){const r=roleOf(k.ship_name,k.role);firstRoles[r]=(firstRoles[r]||0)+1;}
  const fitMap=new Map();
  for(const k of kl){
    if(!(k.items&&k.items.length)) continue;
    const mods=(k.items||[]).map(it=>it.name||(st.names&&st.names[it.type_id])||it.type_id);
    const text=`[${k.ship_name}]\n${mods.join('\n')}`;
    const cur=fitMap.get(text);
    if(cur) cur.count++;
    else fitMap.set(text,{pilot:k.pilot,pilot_id:k.pilot_id,ship:k.ship_name,ship_id:k.ship_id,text,count:1});
  }
  const fitLines=[...fitMap.values()];
  const reinforce={};for(const k of kl){if(!reinforce[k.ship_name])reinforce[k.ship_name]=brClock(k.ts);}
  const conclusions=[];
  const topRole=Object.entries(firstRoles).sort((a,b)=>b[1]-a[1])[0];
  if(topRole) conclusions.push(`${topRole[1]} из ${firstLosses.length} первых потерь — ${topRole[0]}.`);
  const topDmg=sides.flatMap(s=>(s.pilots||[]).map(p=>({name:p.name,damage:p.damage||0}))).sort((a,b)=>(b.damage||0)-(a.damage||0))[0];
  if(topDmg&&topDmg.damage) conclusions.push(`Больше всего урона у ${topDmg.name}: ${topDmg.damage}.`);
  const activeNow=(st.active||[]).some(f=>+f.system_id===+ev.system_id);
  conclusions.push(activeNow?'Сейчас есть активный бой в этой системе.':'Сейчас активного боя в этой системе нет.');
  const risk=activeNow?'высокий':'средний';
  const fc=ev&&ev.forecast;
  const briefLines=[`Система: ${ev.name||ev.system_id}`,`Риск повторной встречи (оценка): ${risk}`,`Состав: ${Object.entries(byRole).map(([r,n])=>r+' '+n).join(', ')||'нет данных'}`,`Оружие: ${weapons.join(', ')||'нет данных'}`,`Первые потери: ${firstLosses.map(k=>k.pilot).join(', ')||'нет данных'}`,`Выводы: ${conclusions.join(' ')}`];
  if(fc&&Array.isArray(fc.factors)) briefLines.push(`Факторы (оценка): ${fc.factors.map(f=>f.label+': '+f.value).join('; ')}`);
  window.__brBrief=briefLines.slice(0,8); const chipList=arr=>(arr||[]).map(t=>`<span class="br-chip">${brShipIcon(t.id,22)}<span class="br-chip-name">${esc(t.name)}</span><b class="br-chip-n">×${+t.n||0}</b></span>`).join(''); const roleChips=Object.entries(byRole).sort((a,b)=>b[1]-a[1]).map(([r,n])=>`<span class="br-chip"><span class="br-chip-name">${esc(r)}</span><b class="br-chip-n">${n}</b></span>`).join(''); const kv=(l,v)=>`<div class="br-kv"><span class="br-kv-label">${esc(l)}</span><span class="br-kv-val">${v}</span></div>`;
  return `<div class="br-briefing">
  <div class="br-brief-head"><p class="br-note-inline">В отчёт попали только те, кто есть в killmail; логистика и поддержка часто не видны.</p><button type="button" class="ghost-btn" data-br-copy-briefing="1">Скопировать брифинг</button></div>
  <section class="br-card"><h4>Состав противника</h4><div class="br-comp-row"><span class="br-comp-role">Роли</span><span class="br-chips">${roleChips||'<span class="br-dim">нет данных</span>'}</span></div><div class="br-comp-row"><span class="br-comp-role">Корабли</span><span class="br-chips">${chipList(enemy.ships_used)||'<span class="br-dim">нет данных</span>'}</span></div></section>
  <section class="br-card"><h4>Капиталы и интердикторы</h4><div class="br-comp-row"><span class="br-comp-role">Капиталы</span><span class="br-chips">${chipList(caps)||'<span class="br-dim">нет данных</span>'}</span></div><div class="br-comp-row"><span class="br-comp-role">Интердикторы</span><span class="br-chips">${chipList(dicts)||'<span class="br-dim">нет данных</span>'}</span></div></section>
  <section class="br-card"><h4>Порядок выбора целей</h4>${kv('Первые потери',firstLosses.map(k=>`<span class="br-kill-target">${brCharLink(k.pilot,k.pilot_id,'br-inline-link')} <small>${brShipLink(k.ship_name||'—',k.ship_id,'br-inline-link')}, ${esc(roleOf(k.ship_name,k.role))}</small></span>`).join(', ')||'<span class="br-dim">нет данных</span>')}${kv('Приоритетные роли',Object.entries(firstRoles).map(([r,n])=>`${esc(r)} <b>${n}</b>`).join(', ')||'<span class="br-dim">нет данных</span>')}${kv('Пилоты на killmail',firstLosses.map(k=>esc(+k.n_attackers||'нет данных')).join(', '))}</section>
  <section class="br-card"><h4>Фиты потерянных кораблей</h4>${fitLines.map((f,i)=>`<details class="br-fit"${i===0?' open':''}><summary class="br-fit-head"><span class="br-fit-ship">${brShipIcon(f.ship_id,22)}${brShipLink(f.ship||'—',f.ship_id,'br-inline-link')}</span><span class="br-fit-pilot">${brCharLink(f.pilot,f.pilot_id,'br-inline-link')}</span>${f.count>1?`<span class="br-fit-count">×${f.count}</span>`:''}</summary><pre class="br-eft">${esc(f.text)}</pre><button type="button" class="ghost-btn" data-br-copy-eft="${esc(f.text)}">Копировать EFT</button></details>`).join('')||'<div class="br-empty">нет данных</div>'}</section>
  <section class="br-card"><h4>Чем наносил урон</h4><div class="br-comp-row"><span class="br-comp-role">Оружие</span><span class="br-chips">${weapons.length?weapons.map(w=>`<span class="br-chip"><span class="br-chip-name">${esc(w)}</span></span>`).join(''):'<span class="br-dim">нет данных</span>'}</span></div><p class="br-note-inline">Тип урона: нет данных SDE.</p></section>
  <section class="br-card"><h4>Подкрепления</h4><div class="br-chips">${Object.entries(reinforce).map(([n,t])=>`<span class="br-chip"><span class="br-chip-name">${esc(n)}</span><b class="br-chip-n">${esc(t)}</b></span>`).join('')||'<span class="br-dim">нет данных</span>'}</div></section>
  <section class="br-card"><h4>Выводы</h4><ol class="br-conclusions">${conclusions.slice(0,3).map(c=>`<li>${esc(c)}</li>`).join('')}</ol></section>
  ${buildForecastHtml(ev)}
  </div>`;
}
function brReportRange(ev){
  if(savedReportManual&&savedReportManual.start&&savedReportManual.end) return {start:savedReportManual.start,end:savedReportManual.end,title:savedReportManual.title||(ev&&ev.title)||'Battle report',notes:savedReportManual.notes||(ev&&ev.notes)||''};
  const kl=(ev&&ev.kill_list||[]).map(k=>+k.ts||0).filter(Boolean);
  if(kl.length){const a=Math.min(...kl)*1000,b=Math.max(...kl)*1000+60000;return {start:new Date(a).toISOString(),end:new Date(b).toISOString(),title:(ev&&ev.title)||'Battle report',notes:(ev&&ev.notes)||''}}
  const t=Date.now();return {start:new Date(t-3600e3).toISOString(),end:new Date(t).toISOString(),title:(ev&&ev.title)||'Battle report',notes:(ev&&ev.notes)||''};
}
async function brUpdateReport(payload,statusEl,btn){
  if(!savedReportId) throw new Error('Отчёт не сохранён');
  if(btn) btn.disabled=true;
  try{
    const key=lastSharedReportId||savedReportId;
    const r=await fetch('/api/reports/'+encodeURIComponent(key)+'/update',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':(st.me&&st.me.csrf)||''},body:JSON.stringify(payload)});
    const d=await r.json().catch(()=>({}));
    if(!r.ok||!d.report) throw new Error(d.error||('HTTP '+r.status));
    const rep=d.report;
    savedReportShared=!!d.shared;lastSharedReportId=rep.id||key;
    savedReportManual=rep.manual||null;savedReportLive=!!rep.live;
    savedReportUpdated=+rep.updated||+rep.created||0;savedReportKind=rep.kind||savedReportKind;
    renderBattleReportPage(rep.event);
    showToast('Отчёт обновлён');
    return rep;
  }catch(e){
    const msg=(e&&e.message)?e.message:'ошибка';
    if(statusEl) statusEl.textContent=msg;
    showToast('Не удалось обновить отчёт: '+msg);
    return null;
  }finally{if(btn) btn.disabled=false}
}
function renderBattleReportPage(o){
  const stage=$('brStage');if(!stage) return;
  if(brReplayTimer){clearInterval(brReplayTimer);brReplayTimer=null;}
  if(brLiveTimer){clearInterval(brLiveTimer);brLiveTimer=null;}
  if(o!==undefined) brPageEvent=o;
  const ev=brPageEvent;
  if(!st.loaded&&!savedReportId){
    stage.innerHTML=`<div class="br-page br-page-empty"><h1>Загрузка Battle report</h1><p>Загружаю данные боя…</p></div>`;
    return;
  }
  if(st.error&&!savedReportId){
    stage.innerHTML=`<div class="br-page br-page-empty"><h1>Ошибка API</h1><p>Не удалось получить данные боя. Повторите запрос.</p><button type="button" class="ghost-btn" data-br-retry="1">Повторить</button></div>`;
    const retry=stage.querySelector('[data-br-retry]');
    if(retry) retry.addEventListener('click',()=>location.reload());
    return;
  }
  if(!ev){
    document.title='Battle report';
    const gone=savedReportId?'Отчёт не найден, ссылка отозвана или срок её действия истёк.':'Событие уже покинуло ленту боёв. Откройте карту, чтобы увидеть актуальные бои.';
    stage.innerHTML=`<div class="br-page br-page-empty"><h1>Battle report недоступен</h1><p>${esc(gone)}</p><a class="ghost-btn" href="/">← К карте</a></div>`;
    return;
  }
  const isCustom=ev.kind==='c'||(!ev.kills&&!ev.ships&&!ev.kill_list&&!ev.attackers);
  if(isCustom){
    const s=info(ev.system_id);
    document.title=`Battle report — ${s.name||ev.system_id||'—'}`;
    const fmt=v=>v?String(v).replace('T',' ').replace('Z','')+' ET':'—';
    stage.innerHTML=`<div class="br-page"><header class="br-page-head"><div><p class="br-eyebrow">Свой battle report</p><h1>${esc(ev.title||'Battle report')}</h1></div><a class="ghost-btn" href="/">← На карту</a></header>
      <section class="br-card"><div class="br-meta"><span>Система: <b>${esc(s.name||ev.system_id||'—')}</b></span><span>Начало: <b>${esc(fmt(ev.start))}</b></span><span>Конец: <b>${esc(fmt(ev.end))}</b></span></div>
      ${ev.notes?`<p class="br-notes">${esc(ev.notes)}</p>`:''}
      <p class="br-empty">Отчёт создан вручную. Киллмейлы для этого интервала не подгружались.</p></section>
      <footer class="br-page-foot"><span>Создано: ${esc(ev.created?new Date(ev.created*1000).toISOString().slice(0,16).replace('T',' ')+' EVE':'—')}</span></footer></div>`;
    return;
  }
  const kind=brKind(),baseInfo=info(ev.system_id),sid=+ev.system_id||0;
  const canEdit=!!(savedReportId&&st.me&&st.me.logged_in&&st.me.full_access);
  const s={...baseInfo,name:ev.name||baseInfo.name,sec:(ev.sec!=null?ev.sec:baseInfo.sec),region:ev.region||baseInfo.region};
  const sides=brSides(ev);
  const totalIsk=sides.reduce((a,x)=>a+Math.max(0,+x.isk_lost||0),0);
  const totalDestroyed=sides.reduce((a,x)=>a+Math.max(0,+x.isk_destroyed||0),0);
  const minutes=+ev.minutes||0;
  const kills=+ev.kills||0;
  const kl=ev.kill_list||[];
  const startTs=kl.length? +kl[0].ts : 0;
  const dateStr=startTs? new Date(startTs*1000).toISOString().replace('T',' ').slice(0,16)+' EVE' : '—';
  const winner=sides.length? sides.slice().sort((a,b)=>(+b.isk_destroyed||0)-(+a.isk_destroyed||0))[0] : null;
  const winnerLost=winner? +winner.isk_lost||0 : 0;
  const summary=sides.length? (totalIsk? (winner? `${esc(winner.name||'Без альянса')} уничтожили ${isk(totalDestroyed)} ISK${winnerLost? ' при потерях '+isk(winnerLost)+' ISK' : ' без потерь'}` : 'Бой без сторон') : 'Бой без стоимости') : 'Бой без атакующих';
  const effBar=sides.map((side,idx)=>{const lost=+side.isk_lost||0;const destroyed=+side.isk_destroyed||0;const total=lost+destroyed;const pct=total>0?destroyed/total*100:0;return `<i data-side="${idx%4}" data-w="${pct.toFixed(1)}"></i>`;}).join('');
  const sidesHtml=sides.map((side,idx)=>{
    const lost=+side.isk_lost||0, destroyed=+side.isk_destroyed||0, total=lost+destroyed;
    const eff=total>0?destroyed/total*100:null;
    const participants=+side.ships_in_battle||0;
    const corps=(side.corps||[]).filter(c=>+c.id).slice(0,12);
    const cc=side.corp_counts||{};
    const corpsHtml=corps.length?corps.map(c=>`<div class="br-corp-row"><span class="br-corp-count">${+(cc[String(c.id)]||cc[c.id]||0)||0}</span>${brLogoLink('corporations',c.id,20,c.name)}${brCorpLink(c.name,c.id,'br-corp-row-name')}</div>`).join(''):'<div class="br-corp-empty">корпорации не указаны</div>';
    // group pilots by id to merge ship + capsule
    const grouped=new Map();
    for(const p of (side.pilots||[])){
      if(!grouped.has(p.id)) grouped.set(p.id,{...p,ships:[]});
      const g=grouped.get(p.id);
      const shipList=Array.isArray(p.ships)&&p.ships.length?p.ships:(p.ship_id?[{id:p.ship_id,name:p.ship_name,lost:p.lost,isk:p.isk,kill_id:p.kill_id}]:[]);
      for(const sh of shipList){
        if(!sh||(!sh.id&&!sh.name)) continue;
        const key=String(sh.id||sh.name);
        if(!g.ships.some(x=>String(x.id||x.name)===key)) g.ships.push({id:sh.id,name:sh.name,lost:!!sh.lost,isk:sh.isk,kill_id:sh.kill_id});
      }
      g.lost = g.lost || !!p.lost || shipList.some(sh=>sh&&sh.lost);
    }
    const pilots=[...grouped.values()].sort((a,b)=>(b.lost?1:0)-(a.lost?1:0));
    const renderPilot=p=>{
      const shipHtml=p.ships.map(sh=>`<span class="br-pilot-ship${sh.lost?' is-lost':''}">${brShipIcon(sh.id,28)}${brShipLink((sh.name||'')+(sh.id===670?' (капсула)':''),sh.id,'br-pilot-ship-name br-ship-link')}</span>`).join('');
      const lostMark=p.lost?'<span class="br-lost-mark">потерян</span>':'';
      const costHtml=p.lost&&p.ships.some(s=>s.isk)?`<span class="br-pilot-cost">${isk(p.ships.reduce((a,s)=>a+(+s.isk||0),0))} ISK</span>`:'';
      const killId=p.lost&&p.ships.find(s=>s.kill_id)?p.ships.find(s=>s.kill_id).kill_id:0;
      const killLink=killId?`<a class="br-killmail" href="https://zkillboard.com/kill/${+killId}/" target="_blank" rel="noopener noreferrer" title="Открыть килл на zKillboard">killmail</a>`:'';
      return `<div class="br-pilot-row${p.lost?' is-lost':''}">${brLogoLink('corporations',p.corp_id,20,p.corp_name)}${brCharLink(p.name,p.id)}${shipHtml}${costHtml}${lostMark}${killLink}</div>`;
    };
    let pilotsHtml='';
    if(pilots.length) pilotsHtml=pilots.map(renderPilot).join('');
    else pilotsHtml='<div class="ship-empty">нет данных</div>';
    return `<article class="br-team" data-side="${idx%4}">
      <header class="br-team-head"><span class="br-team-badge">${idx+1}</span><div class="br-team-id"><span class="br-team-name">${brSideName(side)}</span>${side.estimated?'<span class="br-est" title="Стороны определены эвристически по совместным атакам">предположительно</span>':''}</div><span class="br-team-eff">${eff===null?'—':eff.toFixed(1)+'%'}</span></header>
      ${brLogoRow(side.alliances)}
      <div class="br-team-metrics">
        <div class="br-metric"><span>Потеряно</span><b>${isk(lost)} ISK</b></div>
        <div class="br-metric"><span>Уничтожено</span><b>${isk(destroyed)} ISK</b></div>
        <div class="br-metric"><span>Эффективность</span><b>${eff===null?'—':eff.toFixed(1)+'%'}</b></div>
        <div class="br-metric"><span>Кораблей в бою</span><b>${participants}</b></div>
      </div>
      <div class="br-team-corps"><span class="br-corps-label">Корпорации</span><div class="br-corps-list br-corp-rows">${corpsHtml}</div></div>
      <div class="br-team-pilots"><span class="br-corps-label">Пилоты и корабли</span><div class="br-ship-rows">${pilotsHtml}</div></div>
    </article>`;
  }).join('');
  const killsHtml=kl.length?kl.map(brKillRow).join(''):'<div class="ship-empty">нет киллов</div>';
  const ser=brSeries(ev);
  const cadenceHtml=(kills>=5 && minutes>=1)?`<div class="br-timeline"><div class="br-tl-head"><span class="br-tl-title">Каденция киллов во времени</span><span class="br-tl-range">${esc(brClock(ser.start))} – ${esc(brClock(ser.end))} · ${esc(brDur(ser.end-ser.start))}</span></div><div class="br-tl-chart" role="img" aria-label="Киллы по времени">${ser.counts.map((v,i)=>`<div class="br-tl-col${v?' has':''}" title="${esc(brClock(ser.start+i*ser.bucket))} · ${v}"><i data-h="${Math.max(3,Math.round(v/Math.max(1,...ser.counts)*100))}"></i></div>`).join('')}</div><div class="br-tl-foot"><span>Всего <b>${ser.counts.reduce((a,b)=>a+b,0)}</b></span><span>Пик: <b>${Math.max(...ser.counts)}</b></span><span>Темп: <b>${(ser.counts.reduce((a,b)=>a+b,0)/Math.max(1,(ser.end-ser.start)/60)).toFixed(1)}</b> килл/мин</span></div></div>`:'';
  stage.innerHTML=`<div class="br-page">
    <header class="br-page-head">
      <div class="br-page-title"><span class="sec ${secClass(s.sec)}">${secText(s.sec)}</span><h1>${esc(s.name||sid)}</h1><span class="br-page-region">${esc(s.region||'')}</span>${cardKindTag(ev,kind,!!ev.ended)}${savedReportLive?'<span class="br-live">обновляется</span>':''}</div>
      <div class="br-page-actions"><a class="zk-link" href="${zkUrl(sid)}" target="_blank" rel="noopener noreferrer">zKillboard ↗</a><button type="button" class="ghost-btn" data-br-copy-link="1">${t('copyLink')}</button>${(st.me&&st.me.logged_in&&st.me.full_access)?`${canEdit?`<button type="button" class="ghost-btn" data-br-edit-time="1">Изменить время</button><button type="button" class="ghost-btn" data-br-refresh="1">Обновить</button>`:''}<button type="button" class="ghost-btn" data-br-save-link="1">Сохранить ссылку</button><button type="button" class="ghost-btn" data-br-share="1">Поделиться</button><button type="button" class="ghost-btn" data-br-revoke="1"${savedReportShared?'':' hidden'}>Отозвать ссылку</button>`:''}<div class="br-export-menu"><button type="button" class="ghost-btn" data-br-export-toggle="1">Экспорт ▾</button><div class="br-export-list" hidden><button type="button" class="ghost-btn" data-br-export-png="1">PNG</button><button type="button" class="ghost-btn" data-br-export-jpeg="1">JPEG</button><button type="button" class="ghost-btn" data-br-print="1">Печать</button><button type="button" class="ghost-btn" data-br-export-html="1">HTML</button><button type="button" class="ghost-btn" data-br-export-csv="1">CSV</button><button type="button" class="ghost-btn" data-export="json" data-export-kind="${kind}" data-export-id="${sid}">JSON</button></div></div><a class="ghost-btn" href="/">К карте</a></div>
    </header>
    <p class="br-page-sub">${esc(s.region||'New Eden')} · ${esc(s.name||sid)} · ${dateStr} · длительность ${durText(minutes*60)}</p>
    <div class="br-summary-line">${summary}</div>
    ${(ev.title&&ev.title!=='Battle report')||ev.notes?`<div class="br-report-note">${ev.title&&ev.title!=='Battle report'?`<b>${esc(ev.title)}</b>`:''}${ev.notes?`<span>${esc(ev.notes)}</span>`:''}</div>`:''}
    ${canEdit?`<div class="br-edit-panel" id="brEditPanel" hidden>
      <div class="br-edit-row"><label for="brEditStart">Начало (UTC)</label><input type="datetime-local" id="brEditStart"></div>
      <div class="br-edit-row"><label for="brEditEnd">Конец (UTC)</label><input type="datetime-local" id="brEditEnd"></div>
      <div class="br-edit-row"><label for="brEditTitle">Название</label><input type="text" id="brEditTitle" maxlength="120"></div>
      <div class="br-edit-row"><label for="brEditNotes">Заметки</label><input type="text" id="brEditNotes" maxlength="300"></div>
      <p class="br-note-inline">Если конец в будущем, отчёт обновляется автоматически.</p>
      <div class="br-edit-actions"><button type="button" class="ghost-btn" data-br-edit-save="1">Сохранить</button><button type="button" class="ghost-btn" data-br-edit-cancel="1">Отмена</button><span class="br-note-inline" id="brEditStatus"></span></div>
    </div>`:''}
    <div class="br-eff-bar br-eff-overall" role="img" aria-label="Эффективность сторон">${effBar}</div>
    <nav class="br-tabs" role="tablist">${['participants','summary','timeline','damage','composition','charts','briefing'].map(t=>`<button type="button" class="br-tab" role="tab" aria-selected="false" data-br-tab="${t}">${({participants:'Участники',summary:'Сводка',timeline:'Хронология',damage:'Урон',composition:'Состав',charts:'Графики',briefing:'Брифинг FC'})[t]}</button>`).join('')}</nav>
    <div class="br-page-body">
      <section class="br-tab-panel" data-tab="participants"><div class="br-teams">${sidesHtml}</div></section>
      <section class="br-tab-panel" data-tab="summary"><div class="br-summary-extra">${buildSummaryTab(ev,sides,kl)}</div></section>
      <section class="br-tab-panel" data-tab="timeline"><div class="br-replay-bar"><button type="button" class="ghost-btn" data-br-replay="toggle">Запустить повтор</button><button type="button" class="ghost-btn" data-br-replay="reset">Сброс</button><input type="range" id="brReplay" class="br-replay" min="0" max="${kl.length}" value="${kl.length}" aria-label="Ход повтора боя"><span class="br-replay-info" id="brReplayInfo" role="status" aria-live="polite"></span></div><div class="br-kill-list" id="brKillList">${killsHtml}</div>${cadenceHtml}</section>
      <section class="br-tab-panel" data-tab="damage"><div class="br-damage-extra">${buildDamageTab(sides)}</div></section>
      <section class="br-tab-panel" data-tab="composition"><div class="br-comp-extra">${buildCompTab(sides)}</div></section>
      <section class="br-tab-panel" data-tab="charts"><div class="br-charts-extra">${buildChartsTab(ev,kl,sides)}</div></section>
      <section class="br-tab-panel" data-tab="briefing"><div class="br-briefing-extra">${buildBriefingTab(ev,sides,kl)}</div></section>
    </div>
  </div>`;
  function showTab(t){stage.querySelectorAll('.br-tab-panel').forEach(p=>{p.hidden=p.dataset.tab!==t});stage.querySelectorAll('[data-br-tab]').forEach(b=>{const on=b.dataset.brTab===t;b.classList.toggle('is-active',on);b.setAttribute('aria-selected',on?'true':'false')});}
  stage.querySelectorAll('[data-br-tab]').forEach(b=>b.addEventListener('click',()=>showTab(b.dataset.brTab)));
  showTab('participants');
  const replay=stage.querySelector('#brReplay');
  const killList=stage.querySelector('#brKillList');
  const replayInfo=stage.querySelector('#brReplayInfo');
  const replayToggle=stage.querySelector('[data-br-replay="toggle"]');
  const replayReset=stage.querySelector('[data-br-replay="reset"]');
  if(replay&&killList){
    const total=kl.length;
    let pos=Math.max(0,Math.min(total,+replay.value||total));
    const cumAt=n=>{let s=0;for(let i=0;i<n;i++)s+=+kl[i].isk||0;return s};
    const setInfo=n=>{if(!replayInfo) return;const last=n?kl[n-1]:null;replayInfo.textContent=`${n} из ${total} ${plural(total,'килл','килла','киллов')}${last?' · '+brClock(last.ts):''} · потери ${isk(cumAt(n))} ISK`;};
    const renderKills=n=>{killList.innerHTML=kl.slice(0,n).map(brKillRow).join('')||'<div class="ship-empty">нет киллов</div>';setInfo(n);};
    const stopPlay=(label)=>{if(brReplayTimer){clearInterval(brReplayTimer);brReplayTimer=null}if(replayToggle) replayToggle.textContent=label||'Запустить повтор';};
    renderKills(pos);
    if(replayToggle) replayToggle.addEventListener('click',()=>{
      if(brReplayTimer){stopPlay();return;}
      if(pos>=total){pos=0;replay.value='0';renderKills(0);}
      replayToggle.textContent='Пауза';
      brReplayTimer=setInterval(()=>{
        pos+=1;replay.value=String(pos);renderKills(pos);
        if(pos>=total) stopPlay('Повтор');
      },450);
    });
    if(replayReset) replayReset.addEventListener('click',()=>{stopPlay();pos=0;replay.value='0';renderKills(0);});
    replay.addEventListener('input',()=>{stopPlay();pos=Math.max(0,Math.min(total,+replay.value||0));renderKills(pos);});
  }
  const briefBtn=stage.querySelector('[data-br-copy-briefing]');
  if(briefBtn) briefBtn.addEventListener('click',async()=>{const txt=(window.__brBrief||[]).join('\n');try{await navigator.clipboard.writeText(txt);showToast('Скопировано')}catch(e){showToast('Не удалось')}});
  stage.querySelectorAll('[data-br-copy-eft]').forEach(b=>b.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(b.getAttribute('data-br-copy-eft')||'');showToast('EFT скопирован')}catch(e){showToast('Не удалось')}}));
  const copyBtn=stage.querySelector('[data-br-copy-link]');
  if(copyBtn) copyBtn.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(location.href);showToast('Ссылка скопирована')}catch(e){showToast('Не удалось скопировать')}});
  const saveLinkBtn=stage.querySelector('[data-br-save-link]');
  if(saveLinkBtn) saveLinkBtn.addEventListener('click',()=>saveReportLink(ev,kind,saveLinkBtn));
  const shareBtn=stage.querySelector('[data-br-share]');
  if(shareBtn) shareBtn.addEventListener('click',()=>shareReportLink(ev,kind,shareBtn));
  const revokeBtn=stage.querySelector('[data-br-revoke]');
  if(revokeBtn) revokeBtn.addEventListener('click',()=>revokeReportLink(revokeBtn));
  const printBtn=stage.querySelector('[data-br-print]');
  if(printBtn) printBtn.addEventListener('click',()=>window.print());
  const htmlBtn=stage.querySelector('[data-br-export-html]');
  if(htmlBtn) htmlBtn.addEventListener('click',()=>exportReportHtml(ev));
  const pngBtn=stage.querySelector('[data-br-export-png]');
  if(pngBtn) pngBtn.addEventListener('click',()=>exportReportImage(ev,'image/png'));
  const jpegBtn=stage.querySelector('[data-br-export-jpeg]');
  if(jpegBtn) jpegBtn.addEventListener('click',()=>exportReportImage(ev,'image/jpeg'));
  const csvBtn=stage.querySelector('[data-br-export-csv]');
  if(csvBtn) csvBtn.addEventListener('click',()=>exportReportCsv(ev));
  const toggle=stage.querySelector('[data-br-export-toggle]');
  const list=stage.querySelector('.br-export-list');
  if(toggle&&list) toggle.addEventListener('click',()=>{list.hidden=!list.hidden;});
  stage.querySelectorAll('[data-h]').forEach(el=>{el.style.height=el.dataset.h+'%'});
  stage.querySelectorAll('[data-w]').forEach(el=>{el.style.width=el.dataset.w+'%'});
  const editPanel=stage.querySelector('#brEditPanel');
  const fillEdit=()=>{
    if(!editPanel) return;
    const rg=brReportRange(ev);
    const stIn=stage.querySelector('#brEditStart'),enIn=stage.querySelector('#brEditEnd');
    const tiIn=stage.querySelector('#brEditTitle'),noIn=stage.querySelector('#brEditNotes');
    if(stIn) stIn.value=reportUtcInputValue(new Date(rg.start).getTime());
    if(enIn) enIn.value=reportUtcInputValue(new Date(rg.end).getTime());
    if(tiIn) tiIn.value=rg.title||'';
    if(noIn) noIn.value=rg.notes||'';
  };
  const editBtn=stage.querySelector('[data-br-edit-time]');
  if(editBtn&&editPanel) editBtn.addEventListener('click',()=>{fillEdit();editPanel.hidden=!editPanel.hidden;if(!editPanel.hidden){const f=stage.querySelector('#brEditStart');if(f) f.focus()}});
  const editCancel=stage.querySelector('[data-br-edit-cancel]');
  if(editCancel&&editPanel) editCancel.addEventListener('click',()=>{editPanel.hidden=true});
  const editSave=stage.querySelector('[data-br-edit-save]');
  if(editSave) editSave.addEventListener('click',async()=>{
    const stIn=stage.querySelector('#brEditStart'),enIn=stage.querySelector('#brEditEnd');
    const tiIn=stage.querySelector('#brEditTitle'),noIn=stage.querySelector('#brEditNotes');
    const statusEl=stage.querySelector('#brEditStatus');
    const start=reportTimeToUtcIso(stIn&&stIn.value),end=reportTimeToUtcIso(enIn&&enIn.value);
    if(!start||!end){if(statusEl) statusEl.textContent='Неверный формат времени';return}
    await brUpdateReport({start,end,title:(tiIn&&tiIn.value||'').trim(),notes:(noIn&&noIn.value||'').trim(),refresh:true},statusEl,editSave);
  });
  const refreshBtn=stage.querySelector('[data-br-refresh]');
  if(refreshBtn) refreshBtn.addEventListener('click',async()=>{
    const rg=brReportRange(ev);
    await brUpdateReport({start:rg.start,end:rg.end,title:rg.title||'',notes:rg.notes||'',refresh:true},null,refreshBtn);
  });
  if(savedReportId&&savedReportLive){
    brLiveTimer=setInterval(async()=>{
      if(!savedReportId||!brMode) return;
      try{
        const r=await fetch('/api/reports/'+encodeURIComponent(savedReportId),{cache:'no-store'});
        if(!r.ok) return;
        const d=await r.json(),rep=d.report||{},ev2=rep.event;
        const up=+rep.updated||+rep.created||0;
        if(!ev2||up<=savedReportUpdated) return;
        savedReportUpdated=up;savedReportLive=!!(rep.live||d.live);
        if(rep.manual) savedReportManual=rep.manual;
        brPageEvent=ev2;
        renderBattleReportPage(ev2);
      }catch(e){}
    },15000);
  }
  document.title=`Battle report — ${s.name||sid}`;
}
async function saveReportLink(ev,kind,btn){
  if(!ev) return;
  if(!(st.me&&st.me.logged_in&&st.me.full_access)){showToast('Нужен полный доступ');return}
  if(btn){btn.disabled=true;btn.textContent='Сохраняю…'}
  try{
    const r=await fetch('/api/reports',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':(st.me&&st.me.csrf)||''},body:JSON.stringify({event:ev,kind:kind||'f'})});
    const d=await r.json().catch(()=>({}));
    if(!r.ok) throw new Error(d.error||('HTTP '+r.status));
    const url=new URL(d.url||('/r/'+d.id),location.origin).href;
    try{await navigator.clipboard.writeText(url)}catch(e){}
    showToast('Ссылка на отчёт сохранена и скопирована');
    if(btn){btn.textContent='Ссылка скопирована';setTimeout(()=>{btn.textContent='Сохранить ссылку';btn.disabled=false},1800)}
  }catch(e){
    showToast('Не удалось сохранить отчёт: '+(e.message||'ошибка'));
    if(btn){btn.textContent='Сохранить ссылку';btn.disabled=false}
  }
}
async function shareReportLink(ev,kind,btn){
  if(!(st.me&&st.me.logged_in&&st.me.full_access)){showToast('Нужен полный доступ');return}
  const csrf=(st.me&&st.me.csrf)||'';
  if(btn){btn.disabled=true;btn.textContent='Готовлю ссылку…'}
  try{
    let id=savedReportId;
    if(!id){
      if(!ev) throw new Error('нет данных');
      const r=await fetch('/api/reports',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({event:ev,kind:kind||'f'})});
      const d=await r.json().catch(()=>({}));
      if(!r.ok||!d.id) throw new Error(d.error||('HTTP '+r.status));
      id=d.id;
    }
    const shareReq=rid=>fetch('/api/reports/'+encodeURIComponent(rid)+'/share',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({shared:true})});
    let rs=await shareReq(id);
    if(!rs.ok&&ev){
      const rc=await fetch('/api/reports',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({event:ev,kind:kind||'f'})});
      const dc=await rc.json().catch(()=>({}));
      if(rc.ok&&dc.id){id=dc.id;rs=await shareReq(id);}
    }
    const ds=await rs.json().catch(()=>({}));
    if(!rs.ok||!ds.url) throw new Error(ds.error||('HTTP '+rs.status));
    const url=new URL(ds.url,location.origin).href;
    try{await navigator.clipboard.writeText(url)}catch(e){}
    savedReportShared=true;lastSharedReportId=id;
    const rv=document.querySelector('#brStage [data-br-revoke]');if(rv) rv.hidden=false;
    showToast('Публичная ссылка скопирована');
    if(btn){btn.textContent='Ссылка скопирована';setTimeout(()=>{btn.textContent='Поделиться';btn.disabled=false},1800)}
  }catch(e){
    showToast('Не удалось поделиться: '+(e.message||'ошибка'));
    if(btn){btn.textContent='Поделиться';btn.disabled=false}
  }
}
async function revokeReportLink(btn){
  if(!(st.me&&st.me.logged_in&&st.me.full_access)){showToast('Нужен полный доступ');return}
  const id=lastSharedReportId||savedReportId;
  if(!id){showToast('Сначала откройте сохранённый отчёт');return}
  const csrf=(st.me&&st.me.csrf)||'';
  if(btn){btn.disabled=true;btn.textContent='Отзываю…'}
  try{
    const r=await fetch('/api/reports/'+encodeURIComponent(id)+'/share',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({shared:false})});
    const d=await r.json().catch(()=>({}));
    if(!r.ok) throw new Error(d.error||('HTTP '+r.status));
    savedReportShared=false;lastSharedReportId=null;
    showToast('Публичная ссылка отозвана');
    if(btn){btn.hidden=true;btn.disabled=false;btn.textContent='Отозвать ссылку'}
  }catch(e){
    showToast('Не удалось отозвать ссылку: '+(e.message||'ошибка'));
    if(btn){btn.disabled=false;btn.textContent='Отозвать ссылку'}
  }
}
async function loadSavedReport(){
  if(!savedReportId||savedReportLoaded) return;
  savedReportLoaded=true;
  try{
    const r=await fetch('/api/reports/'+encodeURIComponent(savedReportId),{cache:'no-store'});
    if(!r.ok) throw new Error('report '+r.status);
    const d=await r.json(),rep=d.report||{};
    savedReportKind=rep.kind||null;
    savedReportShared=!!d.shared;lastSharedReportId=savedReportId;
    savedReportManual=(rep.manual&&typeof rep.manual==='object')?rep.manual:null;
    savedReportLive=!!(rep.live||d.live);
    savedReportUpdated=+rep.updated||+rep.created||0;
    if(rep.event){rep.event.created=rep.created;renderBattleReportPage(rep.event)}else renderBattleReportPage(null);
  }catch(e){
    renderBattleReportPage(null);
  }
}
function openBattleReportPage(){
  if(!brMode) return;
  if(savedReportId){loadSavedReport();return}
  const id=+initialParams.s||0;
  if(!id){renderBattleReportPage(null);return}
  if(!st.loaded){if(pendingShareTries++<40) schedulePendingShare();return}
  let ev=findEventById(id,brKind());
  if(!ev) ev=[...(st.active||[]),...(st.gangs||[]),...(st.camps||[]),...(st.ended||[])].find(x=>+x.system_id===id)||null;
  pendingShareTries=0;
  renderBattleReportPage(ev);
}
function syncBrMode(){
  document.body.classList.toggle('br-mode',brMode);
  const stage=$('brStage');if(stage) stage.hidden=!brMode;
}
function renderMapTable(){
  const box=$('mapTableWrap');if(!box) return;
  const fights=(st.active||[]).filter(f=>eventOk(f)&&inFeed(f)),gangs=(st.gangs||[]).filter(q=>eventOk(q)&&inFeed(q));
  const camps=showCamps&&kind==='all'?(st.camps||[]).filter(c=>eventOk(c)&&inFeed(c)):[];
  const rows=[];
  for(const f of fights){
    const s=info(f.system_id);
    rows.push(`<tr><td>Бой</td><td>${esc(s.name)}</td><td>${esc(s.region||'')}</td><td>${+f.pilots||0}</td><td>${+f.kills||0}</td><td>${Math.round(+f.isk||0)}</td><td>${f.minutes!=null?durText(f.minutes):''}</td></tr>`);
  }
  for(const q of gangs){
    const s=info(q.system_id);
    rows.push(`<tr><td>Ганг</td><td>${esc(s.name)}</td><td>${esc(s.region||'')}</td><td>${+q.pilots||0}</td><td>${+q.kills||0}</td><td>${Math.round(+q.isk||0)}</td><td>${q.ago<=0?'только что':q.ago+' мин назад'}</td></tr>`);
  }
  for(const c of camps){
    const s=info(c.system_id);
    rows.push(`<tr><td>Кемп</td><td>${esc(s.name)}</td><td>${esc(s.region||'')}</td><td>${+c.pilots||0}</td><td>${+c.kills||0}</td><td>${Math.round(+c.isk||0)}</td><td>${c.ago<=0?'только что':c.ago+' мин назад'}</td></tr>`);
  }
  box.innerHTML=`<table><caption>Активные бои, ганги и кемпы на карте</caption><thead><tr><th>Тип</th><th>Система</th><th>Регион</th><th>Пилоты</th><th>Потери</th><th>ISK</th><th>Статус</th></tr></thead><tbody>${rows.join('')||'<tr><td colspan="7">Событий нет</td></tr>'}</tbody></table>`;
}

function dangerLabel(d){return d>=60?'высокая':d>=35?'средняя':'низкая'}
function dangerClass(d){return d>=60?'d3':d>=35?'d2':'d1'}
function shareBars(list,label,limit){
  const arr=(list||[]).slice(0,limit||6).map((t,i)=>({name:String((t&&t.name)||'?'),n:+((t&&t.n)||(t&&t.kills)||0),i})).filter(t=>t.n>0).sort((a,b)=>b.n-a.n);
  const total=arr.reduce((a,t)=>a+t.n,0);
  if(!arr.length||!total) return '';
  const max=Math.max(...arr.map(t=>t.n));
  const segs=arr.map(t=>{const p=Math.max(3,Math.round(t.n/max*100)),pct=Math.round(t.n/total*100);return `<span class="bar-seg" data-i="${t.i%6}" data-w="${p}" title="${esc(t.name)} · ${t.n} (${pct}%)"></span>`}).join('');
  const names=arr.map(t=>`<span class="bar-name"><i class="bar-dot" data-i="${t.i%6}"></i>${esc(t.name)} <b>${t.n}</b></span>`).join('');
  return `<div class="bar-block"><div class="ship-title">${esc(label)}</div><div class="bar-stack" role="img" aria-label="${esc(label)}: ${esc(arr.map(t=>`${t.name} ${t.n}`).join(', '))}">${segs}</div><div class="bar-names">${names}</div></div>`;
}
function campCompositionHtml(o){
  const sh=o.ships||{},used=sh.used||[],attackers=o.attackers||[],victims=o.victims||[];
  const pilotLinks=attackers.slice(0,30).map(p=>`<a class="camp-pill" href="https://zkillboard.com/character/${+p.id}/" target="_blank" rel="noopener noreferrer" title="Пилот на zKillboard">${esc(p.name||('Пилот '+p.id))}<b>×${+p.kills||0}</b></a>`).join('');
  const victimRows=victims.map(v=>{
    const href=v.kill_id?`https://zkillboard.com/kill/${+v.kill_id}/`:(v.id?`https://zkillboard.com/character/${+v.id}/`:zkUrl(o.system_id));
    const title=v.kill_id?'Открыть килл на zKillboard':'Открыть на zKillboard';
    const who=[v.alliance&&v.alliance!=='Без альянса'?v.alliance:'',v.corp&&v.corp!=='Без корпорации'?v.corp:''].filter(Boolean).join(' · ');
    return `<a class="camp-victim${v.repeat?' is-repeat':''}" href="${href}" target="_blank" rel="noopener noreferrer" title="${title}${v.repeat?' · повторная жертва корпорации':''}"><span>${esc(v.ship||'?')}${v.repeat?'<i class="rep-mark">повтор</i>':''}</span><span>${esc(v.name||'Пилот')}</span>${who?`<small>${esc(who)}</small>`:''}<b>${isk(v.isk)} ISK</b></a>`;
  }).join('');
  const shipBars=shareBars(used,'Доли кораблей');
  const allyBars=shareBars(o.alliance_stats||[],'Доли альянсов атакующих');
  const repCount=victims.filter(v=>v.repeat).length;
  return `<div class="camp-compose">
    <div class="camp-col">
      <div class="ship-title">Корабли атакующих${used.length?' · '+used.reduce((a,t)=>a+(+t.n||0),0):''}</div>
      <div class="ship-grid">${shipHtml(used)}</div>
      ${shipBars}${allyBars}
      <div class="ship-title camp-title">Пилоты · ${attackers.length}</div>
      <div class="camp-list">${pilotLinks||'<span class="ship-empty">пилоты не указаны</span>'}</div>
    </div>
    <div class="camp-col">
      <div class="ship-title">Жертвы · ${victims.length}${repCount?` · <span class="rep-count">повторных: ${repCount}</span>`:''}</div>
      <div class="camp-victims">${victimRows||'<span class="ship-empty">жертв нет</span>'}</div>
    </div>
  </div>`;
}
function partyChips(list,kind){
  const seen=new Set(),out=[];
  for(const it of list||[]){
    const n=String((it&&it.name)||'').trim();
    if(!n||n==='…'||seen.has(n.toLowerCase())) continue;
    seen.add(n.toLowerCase());
    if(kind==='ally') out.push(`<button type="button" class="party-chip ally" data-filter-ally="${esc(n)}" title="Показать события с альянсом ${esc(n)}">${esc(n)}</button>`);
    else out.push(brCorpLink(n,it&&it.id,'party-chip corp'));
  }
  return out;
}
function participantsHtml(o){
  const allies=partyChips(eventAlliances(o),'ally'),corps=partyChips(eventCorps(o),'corp');
  if(!allies.length&&!corps.length) return '';
  const chips=list=>list.length?list.slice(0,8).join('')+(list.length>8?`<span class="party-more">+${list.length-8}</span>`:''):'<span class="party-empty">нет данных</span>';
  return `<div class="card-parties"><div class="party-row"><span class="party-label">Альянсы</span><span class="party-chips">${chips(allies)}</span></div><div class="party-row"><span class="party-label">Корпорации</span><span class="party-chips">${chips(corps)}</span></div></div>`;
}
function systemDetailHtml(sid){
  sid=+sid||0;const s=info(sid);
  const bits=[`<span class="sys-sec ${secClass(s.sec)}">${secText(s.sec)}</span>`];
  if(s.region) bits.push(esc(s.region));
  if(isWhSystem(sid)){const cls=whClassOf(s.region,s.name);if(cls) bits.push(`<span class="sys-wh" title="${esc(whClassTip(cls))}">${esc(cls)}</span>`)}
  const jd=jumpsText(sid);
  if(jd!=null) bits.push(jd===0?'<b>вы здесь</b>':`<b>${jd}</b> ${plural(jd,'прыжок','прыжка','прыжков')} от вас`);
  return bits.join(' · ');
}
function detailHtml(o,cardKind,opts){
  opts=opts||{};
  const sid=+o.system_id||0,url=zkUrl(sid);
  const isGang=cardKind==='g',isCamp=cardKind==='c';
  const rows=[],row=(label,value)=>`<div class="detail-row"><span class="detail-label">${label}</span><span class="detail-value">${value}</span></div>`;
  if(isCamp){
    rows.push(row('Удержание',`<b>${durText(o.minutes)}</b> · ${+o.kills||0} ${plural(+o.kills||0,'килл','килла','киллов')} · последний ${esc(o.ago<=0?'только что':`${+o.ago||0} мин назад`)}`));
  }else if(isGang){
    const route=routeChain(o.trail),jumps=Math.max(0,gangPath(o.trail).length-1);
    if(route) rows.push(row('Маршрут',`<span class="route-chain">${route}</span>${jumps>1?` · <b>${jumps}</b> ${plural(jumps,'прыжок','прыжка','прыжков')} по вратам`:''}`));
  }else{
    const bars=o.bars||[],recent5=lastBarsSum(bars,5),prev5=lastBarsSum(bars,5,5);
    rows.push(row('Активность',`<b>${recent5}</b> ${plural(recent5,'потеря','потери','потерь')} за 5 мин · <b>${recent5+prev5}</b> за 10 мин · идёт ${durText(o.minutes)}`));
  }
  const rt=battleRoute(sid);
  if(rt&&rt.jumps>0) rows.push(row('Маршрут',`<b>${rt.jumps}</b> ${plural(rt.jumps,'прыжок','прыжка','прыжков')} ${routeFromText(rt.from)} · <a href="${esc(dotlanRouteUrl(rt.from,rt.to))}" target="_blank" rel="noopener noreferrer">Dotlan ↗</a><br><span class="route-mini">${esc(routeText(rt.path))}</span>`));
  else if(rt) rows.push(row('Маршрут',`<b>вы здесь</b> · ${routeFromText(rt.from)}`));
  rows.push(row('Система',systemDetailHtml(sid)));
  if(o.ended) rows.push(row('Завершён',esc(relAgo(Date.now()/1000-(+o.ended||0)))));
  const report=isCamp?campCompositionHtml(o):battleReport(o);
  const parties=isCamp?'':participantsHtml(o);
  const src=routeSource(),rtBtn=src&&src!==sid?`<button type="button" class="ghost-btn card-route" data-map-route="${sid}" aria-pressed="${routeTo===sid}">${routeTo===sid?'Скрыть маршрут':'Маршрут на карте'}</button>`:'';
  const mapBtn=opts.popup?'':`<button type="button" class="ghost-btn card-onmap" data-focus-map="${sid}" title="Показать систему на карте">На карте</button>`;
  const watchBtn=`<button type="button" class="ghost-btn card-watch" data-watch-system="${sid}">${watchedSystems.has(sid)?'Не следить':'Следить'}</button>`;
  const hint=opts.popup?'':'<span class="card-hint">клик по стороне, альянсу или кораблю — фильтр</span>';
  const dotlan=`<a class="zk-link" href="https://evemaps.dotlan.net/system/${encodeURIComponent(info(sid).name||String(sid))}" target="_blank" rel="noopener noreferrer" title="Открыть ${esc(info(sid).name)} на Dotlan">Dotlan ↗</a>`;
  return `${report}${rows.length?`<div class="card-detail">${rows.join('')}</div>`:''}${parties}<div class="card-links"><a class="zk-link" href="${url}" target="_blank" rel="noopener noreferrer">zKillboard ↗</a>${dotlan}<button type="button" class="ghost-btn card-share" data-share-system="${sid}">Поделиться</button>${mapBtn}${watchBtn}${rtBtn}${hint}</div>`;
}
function cardMore(o,cardKind){
  return `<div class="card-more"><div class="card-more-in">${detailHtml(o,cardKind)}${killsBlockHtml(+o.system_id||0)}</div></div>`;
}
function cardSideChips(o){
  const sides=((o.ships||{}).battle_sides||[]);
  if(sides.length<2) return '';
  const total=sides.reduce((a,s)=>a+Math.max(0,+s.isk_lost||0),0);
  return `<span class="card-sides" aria-label="Стороны боя">${sides.map((side,idx)=>{
    const name=String(side.name||'Без альянса'),can=name&&name!=='Без альянса';
    const eff=total>0?Math.round((total-Math.max(0,+side.isk_lost||0))/total*100):null;
    const attrs=can?` data-filter-ally="${esc(name)}" title="Фильтр по альянсу ${esc(name)}${eff!=null?` · ${eff}% ISK-эффективность`:''}"`:' title="Без альянса"';
    return `<button type="button" class="card-side" data-side="${idx%4}"${attrs}><i>${idx+1}</i><span>${esc(name)}</span>${eff!=null?`<b>${eff}%</b>`:''}</button>`;
  }).join('')}</span>`;
}
function eventSummary(o,isGang){
  if(eventKind(o)==='c'){
    const ago=o.ago<=0?'только что':`${+o.ago||0} мин назад`;
    const span=o.minutes>0?`удержание ${durText(o.minutes)}`:'';
    const top=topShipText((o.ships||{}).used,3);
    const victims=(o.victims||[]).slice(0,3).map(v=>v.name).filter(Boolean);
    const top1=topShipText((o.ships||{}).used,1);
    const facts=[span,ago];
    if(top) facts.push(`флот: ${esc(top)}`);
    if(victims.length) facts.push(`жертвы: ${esc(victims.join(', '))}${(o.victims||[]).length>3?'…':''}`);
    return {
      meta:`<span><b>${+o.pilots||0}</b> ${plural(+o.pilots||0,'пилот','пилота','пилотов')}</span><span><b>${+o.kills||0}</b> ${plural(+o.kills||0,'килл','килла','киллов')}</span><span><b>${isk(o.isk)}</b> ISK</span><span class="trend">${esc(ago)}</span>`,
      sub:`<span class="card-allies">${allies(o.alliances)||'&nbsp;'}</span><span class="trail-count">${esc(top1||'кемп')}</span>`,
      facts:facts.map(x=>`<span>${x}</span>`).join('')
    };
  }
  if(isGang){
    const ago=o.ago<=0?'только что':o.ago+' мин назад';
    const trail=o.trail&&o.trail.length>1?`${o.trail.length} ${plural(o.trail.length,'система','системы','систем')}`:'';
    const facts=[],route=routeText(o.trail),top=topShipText((o.ships||{}).lost,2);
    if(route) facts.push(`маршрут: ${esc(route)}`);
    if(top) facts.push(`топ потерь: ${esc(top)}`);
    if(!facts.length) facts.push(`${trail||'в одной системе'} · ${ago}`);
    return {
      meta:`<span><b>${o.pilots}</b> ${plural(o.pilots,'пилот','пилота','пилотов')}</span><span><b>${o.kills}</b> ${plural(o.kills,'килл','килла','киллов')}</span><span><b>${isk(o.isk)}</b> ISK</span><span class="trend">${ago}</span>`,
      sub:`${cardSideChips(o)||`<span class="card-allies">${allies(o.alliances)||'&nbsp;'}</span>`}<span class="trail-count">${trail}</span>`,
      facts:facts.map(x=>`<span>${x}</span>`).join('')
    };
  }
  const bars=o.bars||[],mx=Math.max(1,...bars);
  const spark=bars.map(v=>`<i data-spark="${Math.max(8,Math.round(v/mx*100))}"></i>`).join('');
  const tr=o.trend>2?['up','разгорается']:o.trend<-2?['down','затухает']:null;
  const recent5=lastBarsSum(bars,5),top=topShipText((o.ships||{}).lost,2);
  const facts=[`идёт ${durText(o.minutes)}`,`за 5 мин: <b>${recent5}</b> ${plural(recent5,'потеря','потери','потерь')}`];
  if(top) facts.push(`топ потерь: ${esc(top)}`);
  return {
    meta:`<span><b>${o.pilots}</b> ${plural(o.pilots,'пилот','пилота','пилотов')}</span><span><b>${o.kills}</b> ${plural(o.kills,'потеря','потери','потерь')}</span><span><b>${isk(o.isk)}</b> ISK</span>${tr?`<span class="trend ${tr[0]}">${tr[1]}</span>`:''}`,
    sub:`${cardSideChips(o)||`<span class="card-allies">${allies(o.alliances)||'&nbsp;'}</span>`}<span class="spark" aria-hidden="true">${spark}</span>`,
    facts:facts.map(x=>`<span>${x}</span>`).join('')
  };
}
function cardKindTag(o,kind,ended){
  if(ended) return '<span class="card-tag tag-done">завершён</span>';
  if(kind==='c') return `<span class="card-tag camp-tag${o.hot?' hot':''}">${o.hot?'горячий кемп':'кемп'}</span>`;
  if(kind==='g') return '<span class="card-tag tag-gang">ганг</span>';
  return '<span class="card-tag tag-fight">бой</span>';
}
function cardHeadHtml(o,sid,kind,opts){
  opts=opts||{};
  const s=info(sid),tag=opts.popup?'div':'span';
  const right=opts.popup
    ?`<button type="button" class="map-pop-close" data-pop-close aria-label="Закрыть карточку" title="Закрыть"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg></button>`
    :`<span class="card-caret" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></span>`;
  const brBtn=`<button type="button" class="card-br" data-br-open="${sid}" data-br-kind="${kind}" title="Battle report — открыть отчёт по этому бою" aria-label="Battle report">Отчёт</button>`;
  const kebab=`<details class="card-menu"><summary aria-label="Ещё действия" title="Ещё действия">⋯</summary><div class="card-menu-body"><button type="button" class="ghost-btn" data-export="json" data-export-kind="${kind}" data-export-id="${sid}" title="Скачать событие в JSON">Скачать JSON</button><button type="button" class="ghost-btn" data-export="text" data-export-kind="${kind}" data-export-id="${sid}" title="Скопировать краткий отчёт">Копировать отчёт</button></div></details>`;
  return `<${tag} class="card-head${opts.popup?' map-pop-head':''}"><span class="sec ${secClass(s.sec)}">${secText(s.sec)}</span><a class="card-name card-zk" href="${zkUrl(sid)}" target="_blank" rel="noopener noreferrer" title="Открыть ${esc(s.name)} на zKillboard">${esc(s.name)}</a>${opts.noTag?'':cardKindTag(o,kind,!!opts.ended)}<span class="card-region">${esc(s.region||'')}</span>${brBtn}${kebab}${right}</${tag}>`;
}
function eventCardHtml(o,kind,opts){
  opts=opts||{};
  const sid=+o.system_id||0,key=opts.key||((kind==='c'?'c':kind==='g'?'g':'f')+sid);
  const sel=selected===sid,open=expandedKey===key;
  const sm=eventSummary(o,kind==='g');
  const classes=['card'];if(kind==='g') classes.push('gang');if(kind==='c') classes.push('camp');if(opts.ended) classes.push('card-history');if(sel) classes.push('is-selected');if(open) classes.push('is-open');
  const facts=sm.facts+(opts.ended?`<span>завершён ${esc(opts.endedTxt||relAgo(Date.now()/1000-(+o.ended||0)))}</span>`:'');
  return `<div class="${classes.join(' ')}" role="button" tabindex="0" aria-expanded="${open}" aria-pressed="${sel}" data-id="${sid}" data-key="${key}">
    ${cardHeadHtml(o,sid,kind,{ended:!!opts.ended})}
    ${fcRow(o,kind)}
    <span class="card-meta">${sm.meta}</span>
    <span class="card-sub">${sm.sub}</span>
    <span class="card-facts">${facts}</span>
    ${cardMore(o,kind)}
  </div>`;
}
function cardFight(f){const sid=+f.system_id||0;return eventCardHtml(f,'f',{key:'f'+sid})}
function cardGang(q){const sid=+q.system_id||0;return eventCardHtml(q,'g',{key:'g'+sid})}
function cardCamp(c){const sid=+c.system_id||0;return eventCardHtml(c,'c',{key:'c'+sid})}
function cardEnded(f,idx){
  const sid=+f.system_id||0,key='e'+sid+'-'+Math.round(+f.ended||0)+'-'+idx;
  const endedTxt=relAgo(Date.now()/1000-(+f.ended||0));
  return eventCardHtml(f,'f',{key,ended:true,endedTxt});
}
let tickerBase=[],tickerNews=[],tickerKey='',newsLoaded=false,newsBusy=false,newsAgain=false;
const tickerEl=$('ticker'),tickerGroup=$('tickerGroup'),tickerGroupClone=$('tickerGroupClone');
const NEWS_CATS={news:'Новости','patch-notes':'Патчноуты',community:'Сообщество'};
let newsCat='news';
try{const saved=localStorage.getItem('zames-news-category');if(NEWS_CATS[saved]) newsCat=saved}catch(e){}
const TICKER_CATS={summary:'Сводка',events:'События',market:'Рынок',stats:'Ущерб за час',status:'Статус EVE',news:'Новости'};
const TICKER_KEY_CAT={'Сводка':'summary','Фильтр':'summary','Данные':'summary','PLEX':'market','Рынок':'market','EVE':'status','Ущерб':'stats','Рекорд':'stats','Альянсы':'stats'};
let tickerCats={summary:true,events:true,market:true,stats:true,status:true,news:true};
try{const saved=JSON.parse(localStorage.getItem('zames-ticker-cats-v1')||'null');if(saved&&typeof saved==='object')for(const k in tickerCats) if(typeof saved[k]==='boolean') tickerCats[k]=saved[k]}catch(e){}
function tickerCatOf(it){return it.cat&&TICKER_CATS[it.cat]?it.cat:(TICKER_KEY_CAT[it.key]||'events')}
function syncTickerCats(){document.querySelectorAll('[data-ticker-cat]').forEach(b=>b.setAttribute('aria-pressed',String(!!tickerCats[b.dataset.tickerCat])))}
document.querySelectorAll('[data-ticker-cat]').forEach(b=>b.addEventListener('click',()=>{
  const k=b.dataset.tickerCat;if(!TICKER_CATS[k]) return;
  tickerCats[k]=!tickerCats[k];
  try{localStorage.setItem('zames-ticker-cats-v1',JSON.stringify(tickerCats))}catch(e){}
  syncTickerCats();renderTicker();
}));
syncTickerCats();
function syncNewsTabs(){document.querySelectorAll('[data-news-cat]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.newsCat===newsCat)))}
document.querySelectorAll('[data-news-cat]').forEach(b=>b.addEventListener('click',()=>{
  const cat=b.dataset.newsCat;if(!NEWS_CATS[cat]||cat===newsCat) return;
  newsCat=cat;try{localStorage.setItem('zames-news-category',cat)}catch(e){}
  syncNewsTabs();newsLoaded=false;loadNews();
}));
function tickerItemHtml(it){
  const key=`<b class="tick-key">${esc(it.key)}</b>`;
  if(it.href) return `<a class="ticker-item" href="${esc(it.href)}" target="_blank" rel="noopener noreferrer">${key}<span>${esc(it.text)} ↗</span></a>`;
  return `<span class="ticker-item">${key}<span>${esc(it.text)}</span></span>`;
}
function renderTicker(){
  const all=tickerBase.concat(tickerNews);
  if(!all.length) return;
  const seen=new Set();
  const uniq=all.filter(it=>{
    const k=String(it.key||'')+'|'+String(it.text||'')+'|'+String(it.href||'');
    if(seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  let items=uniq.filter(it=>tickerCats[tickerCatOf(it)]!==false);
  if(!items.length) items=[{key:'Строка',text:'данные появятся после получения полного доступа'}];
  const html=items.map(tickerItemHtml).join('');
  if(html===tickerKey) return;
  tickerKey=html;
  tickerGroup.innerHTML=html;
  tickerGroupClone.innerHTML=html;
  tickerEl.hidden=false;
  const track=tickerGroup.parentElement;
  if(track){const w=Math.max(tickerGroup.scrollWidth||0,tickerGroup.getBoundingClientRect().width||0);track.style.animationDuration=Math.max(48,Math.ceil(w/42))+'s'}
}
async function loadNews(){
  if(newsBusy){newsAgain=true;return}
  newsBusy=true;
  const cat=newsCat;
  try{
    const r=await fetch('/api/news?category='+encodeURIComponent(cat));
    if(!r.ok) throw new Error('news '+r.status);
    const d=await r.json(),items=Array.isArray(d.items)?d.items:[];
    const label=NEWS_CATS[cat]||'EVE News';
    const next=items.slice(0,4).map(it=>({key:label,text:String(it&&it.title||''),href:String(it&&it.link||''),cat:'news'}))
      .filter(it=>it.text&&/^https?:\/\//.test(it.href));
    if(!next.length) throw new Error('news empty');
    if(cat===newsCat){tickerNews=next;newsLoaded=true}else newsAgain=true;
  }catch(e){
    if(cat===newsCat&&!newsLoaded&&!tickerNews.length) tickerNews=[{key:NEWS_CATS[cat]||'EVE Online',text:'Новости и патчноуты на eveonline.com',href:'https://www.eveonline.com/news',cat:'news'}];
  }finally{
    newsBusy=false;renderTicker();
    if(newsAgain){newsAgain=false;loadNews()}
  }
}
function syncTopbarHeight(){
  const bar=document.querySelector('.topbar');if(!bar) return;
  document.documentElement.style.setProperty('--topbar-h',Math.max(1,Math.round(bar.getBoundingClientRect().height))+'px');
  renderMapPopPos();
}
function setStat(id,value){
  const el=$(id);if(!el) return;
  const s=String(value);
  if(el.textContent!==s) el.textContent=s;
}
function syncFilterA11y(){
  const mobile=window.matchMedia&&matchMedia('(max-width:760px)').matches;
  filterPanel.setAttribute('aria-modal',String(!!(mobile&&filterOpen)));
  for(const el of [document.querySelector('.topbar'),document.querySelector('.workspace')]) if(el) el.inert=filterOpen&&!!mobile;
}
function renderHotspots(){
  const box=$('hotspotPanel');if(!box) return;
  const top=(st.active||[]).filter(f=>eventOk(f)&&inFeed(f)).sort((a,b)=>(+b.kills||0)-(+a.kills||0)).slice(0,4);
  if(!top.length){box.innerHTML='';box.hidden=true;return}
  box.hidden=false;
  box.innerHTML='<b>'+t('hotspots')+'</b>'+top.map(f=>`<div class="hotspot-item" data-hotspot-system="${+f.system_id}"><span>${esc(info(+f.system_id).name||f.system_id)}</span><span>${+f.kills||0} · ${isk(+f.isk||0)}</span></div>`).join('');
  box.querySelectorAll('[data-hotspot-system]').forEach(el=>el.addEventListener('click',()=>{const id=+el.dataset.hotspotSystem;if(sys.has(id)){flyTo(id);showToast(info(id).name)}}));
}
function panel(){
  notifyWatchedFights();
  renderHotspots();
  syncCapitals();
  syncFilterUi();
  renderShipOptions();
  document.querySelectorAll('[data-kind]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.kind===kind));
  document.querySelectorAll('[data-sec]').forEach(b=>{const v=b.dataset.sec;b.setAttribute('aria-pressed',v==='all'?String(secSet.size===0):String(secSet.has(v)))});
  const fights=kind==='gang'?[]:(st.active||[]).filter(f=>eventOk(f));
  const gangs=kind==='fight'?[]:(st.gangs||[]).filter(q=>eventOk(q));
  const camps=kind==='all'?(st.camps||[]).filter(c=>eventOk(c)):[];
  const heatOk=kind==='gang'?[]:(heatList()||[]).filter(h=>ok(h[0]));
  const kills=heatOk.reduce((a,b)=>a+b[1],0);
  setStat('statFights',fights.length);
  setStat('statGangs',gangs.length);
  setStat('statCamps',camps.length);
  setStat('statKills',kills);
  const per=periodShort(adv.heat);
  const scope=filterActive()?`в радиусе ${radius} ${plural(radius,'прыжка','прыжков','прыжков')} от ${info(origin).name}`:'на всей карте';
  const scopeShort=filterActive()?`≤ ${radius} пр. от ${info(origin).name}`:'вся карта';
  $('statFightsLabel').textContent='Крупные бои';
  $('statGangsLabel').textContent=wormholeMode?'Ганги (скрыты)':'Ганги рядом';
  $('statCampsLabel').textContent=wormholeMode?'Кемпы (скрыты)':'Кемпы';
  $('statKillsLabel').textContent=`Потери за ${per}`;
  const scopeEl=$('statsScope');
  if(scopeEl){scopeEl.textContent=scopeShort;scopeEl.title=scope}
  $('statFightsLabel').title=`Крупные бои ${scope}`;
  $('statGangsLabel').title=`Ганги ${scope}`;
  $('statCampsLabel').title=trEn('Кемпы: 2+ общих атакующих и 2+ килла за 10 минут')+' '+trEn(scope);
  $('statKillsLabel').title=`Потери за ${per} ${scope}`;
  const chunks=[];let hotText='',gangText='',campText='';
  if(kind!=='gang'){
    const reg={};
    for(const [id,n] of heatOk){const r=info(id).region||'вне карты';reg[r]=(reg[r]||0)+n}
    const wh=Object.entries(reg).filter(([r])=>isWormholeRegion(r)).reduce((a,[,n])=>a+n,0);
    const top=Object.entries(reg).filter(([r])=>!isWormholeRegion(r)).sort((a,b)=>b[1]-a[1]).slice(0,3).map(([r,n])=>`${r} (${n})`);
    if(wh>0) top.push(`Червоточины (${wh})`);
    if(top.length){hotText=top.join(' · ');chunks.push(`Горячие регионы: ${hotText}`)}
  }
  if(kind!=='fight'&&gangs.length){
    const gr={};let gwh=0;
    for(const q of gangs){
      const r=info(q.system_id).region||'вне карты';
      if(isWormholeRegion(r)) gwh++; else gr[r]=(gr[r]||0)+1;
    }
    const gtop=Object.entries(gr).sort((a,b)=>b[1]-a[1]).slice(0,3).map(([r,n])=>`${r} (${n})`);
    if(gwh>0) gtop.push(`Червоточины (${gwh})`);
    if(gtop.length){gangText=gtop.join(' · ');chunks.push(`Ганги: ${gangText}`)}
  }
  if(kind==='all'&&camps.length){
    const cr={};let cwh=0;
    for(const c of camps){
      const r=info(c.system_id).region||'вне карты';
      if(isWormholeRegion(r)) cwh++; else cr[r]=(cr[r]||0)+1;
    }
    const ctop=Object.entries(cr).sort((a,b)=>b[1]-a[1]).slice(0,3).map(([r,n])=>`${r} (${n})`);
    if(cwh>0) ctop.push(`Червоточины (${cwh})`);
    if(ctop.length){campText=ctop.join(' · ');chunks.push(`Кемпы: ${campText}`)}
  }
  $('sum').textContent=chunks.length?chunks.join(' · '):(kind==='gang'?'Пока тихо — гангов нет.':kind==='fight'?'Пока тихо — крупных боёв нет.':'Пока тихо — крупных боёв, гангов и кемпов нет.');
  const tickItems=[];
  if(feedLocked()){tickerBase=[];tickerKey='';if(tickerEl) tickerEl.hidden=true}
  else if(!st.loaded) tickItems.push({key:'Сводка',text:'загружаю данные карты и ленты…'});
  else{
    const fs=fights.length,gs=gangs.length,cs=camps.length;
    tickItems.push({key:'Сводка',text:`${scopeShort}: ${fs} ${plural(fs,'крупный бой','крупных боя','крупных боёв')} · ${gs} ${plural(gs,'ганг','ганга','гангов')} · ${cs} ${plural(cs,'кемп','кемпа','кемпов')} · ${kills} ${plural(kills,'потеря','потери','потерь')} за ${per}`});
    const mk=st.market||{};
    const priceTxt=v=>v>=1e6?(v/1e6).toFixed(2)+' млн':isk(v);
    const changeTxt=c=>c==null?'':` · ${c>0?'+':''}${Number(c).toFixed(2)}%`;
    if(mk.plex){
      const ptxt=priceTxt(+mk.plex);
      tickItems.push({key:'PLEX',text:`${ptxt} ISK${changeTxt(mk.plex_change)}${mk.stale?' · данные устарели':''} · средняя цена ESI`});
    }
    for(const it of (mk.items||[])){
      if(!it||it.name==='PLEX'||+it.id===+mk.type_id) continue;
      const p=+it.price||0;if(!p) continue;
      tickItems.push({key:'Рынок',text:`${it.name}: ${priceTxt(p)} ISK${changeTxt(it.change)}${mk.stale?' · данные устарели':''} · средняя цена ESI`});
    }
    const eve=st.eve||{};
    if(eve.indicator) tickItems.push({key:'EVE',text:`Tranquility: ${STATUS_IND[eve.indicator]||String(eve.indicator)}`,href:'https://status.eveonline.com/'});
    const hr=st.hour||{};
    if(hr.kills){
      const top=topShipText(hr.top_ships,3);
      const chg=hr.kills_change==null?'':` · ${hr.kills_change>0?'+':''}${hr.kills_change}% к прошлому часу`;
      tickItems.push({key:'Ущерб',text:`за час: ${+hr.kills||0} ${plural(+hr.kills||0,'потеря','потери','потерь')} на ${isk(hr.isk)} ISK${chg}${top?' · чаще гибнут: '+top:''}`});
    }
    if(hr.biggest&&+hr.biggest.isk>0){
      const b=hr.biggest,sid=+b.system_id||0,sys=b.system||info(sid).name;
      tickItems.push({key:'Рекорд',text:`самая дорогая потеря часа: ${b.ship} · ${isk(b.isk)} ISK · ${sys}${b.region?' ('+b.region+')':''}`,href:sid?zkUrl(sid):''});
    }
    if((hr.top_allies||[]).length){
      const txt=hr.top_allies.map(a=>`${a.name} ×${+a.n||0}${+a.isk>0?' ('+isk(a.isk)+' ISK)':''}`).join(' · ');
      tickItems.push({key:'Альянсы',text:`больше всех теряют за час: ${txt}`});
    }
    const fsum=filterSummaryText();
    if(fsum) tickItems.push({key:'Фильтр',text:fsum});
    const topFights=fights.slice().sort((a,b)=>(+b.isk||0)-(+a.isk||0)||(+b.kills||0)-(+a.kills||0)).slice(0,2);
    for(const f of topFights){
      const s=info(f.system_id),sides=((f.ships||{}).battle_sides||[]).length;
      const txt=`${s.name} (${s.region||'—'}) · ${+f.pilots||0} ${plural(+f.pilots||0,'пилот','пилота','пилотов')} · ${+f.kills||0} ${plural(+f.kills||0,'потеря','потери','потерь')} · ${isk(f.isk)} ISK${sides>=2?' · сторон: '+sides:''} · идёт ${durText(f.minutes)}`;
      tickItems.push({key:'Бой',text:txt,href:zkUrl(f.system_id)});
    }
    const topGangs=gangs.slice().sort((a,b)=>(+b.isk||0)-(+a.isk||0)||(+b.kills||0)-(+a.kills||0)).slice(0,2);
    for(const q of topGangs){
      const s=info(q.system_id),route=routeText(q.trail),ago=q.ago<=0?'только что':`${+q.ago||0} мин назад`;
      const txt=`${s.name} (${s.region||'—'}) · ${+q.pilots||0} ${plural(+q.pilots||0,'пилот','пилота','пилотов')} · ${+q.kills||0} ${plural(+q.kills||0,'килл','килла','киллов')} · ${isk(q.isk)} ISK${route?' · '+route:''} · ${ago}`;
      tickItems.push({key:'Ганг',text:txt,href:zkUrl(q.system_id)});
    }
    const topCamps=camps.slice().sort((a,b)=>(+b.kills||0)-(+a.kills||0)||(+b.isk||0)-(+a.isk||0)).slice(0,2);
    for(const c of topCamps){
      const s=info(c.system_id),ago=c.ago<=0?'только что':`${+c.ago||0} мин назад`;
      const txt=`${s.name} (${s.region||'—'}) · ${+c.pilots||0} ${plural(+c.pilots||0,'пилот','пилота','пилотов')} · ${+c.kills||0} ${plural(+c.kills||0,'килл','килла','киллов')} · ${isk(c.isk)} ISK${c.minutes>0?' · удержание '+durText(c.minutes):''} · ${ago}`;
      tickItems.push({key:'Кемп',text:txt,href:zkUrl(c.system_id)});
    }
    const eventRestricted=!!(adv.pilots||adv.kills||adv.isk||adv.ally.trim()||adv.ship.trim());
    const tickerHeat=eventRestricted?heatOk.filter(h=>fights.some(f=>+f.system_id===+h[0])||gangs.some(q=>+q.system_id===+h[0])||camps.some(c=>+c.system_id===+h[0])):heatOk;
    const topSys=tickerHeat.slice().sort((a,b)=>(+b[1]||0)-(+a[1]||0)||(+a[0])-(+b[0])).slice(0,3);
    for(const h of topSys){
      const id=+h[0],s=info(id),n=+h[1]||0,last=+h[2]||0;
      tickItems.push({key:'Система',text:`${s.name} (${s.region||'—'}) · ${n} ${plural(n,'потеря','потери','потерь')} за ${per} · последняя ${relAgo(last*60)}`,href:zkUrl(id)});
    }
    if(hotText&&!eventRestricted) tickItems.push({key:'Регионы',text:hotText});
    if(gangText) tickItems.push({key:'Ганги',text:gangText});
    if(campText) tickItems.push({key:'Кемпы',text:campText});
    const syncAt=lastOkAt?` · обновлено ${relAgo((Date.now()-lastOkAt)/1000)}`:'';
    tickItems.push({key:'Данные',text:`zKillboard · CCP ESI/SDE${st.feed_ok?' · лента на связи':' · лента недоступна'}${syncAt}`});
  }
  tickerBase=tickItems;renderTicker();
  renderMapTable();
  let html='',feedCount='загрузка…',feedTotal=0;
  if(feedLocked()){html='<div class="state"><b>Доступ закрыт</b><span>Введите пароль DarkSide, чтобы увидеть ленту боёв.</span></div>';feedCount='доступ ограничен';}
  else if(!st.loaded&&st.error) html='<div class="state"><b>Нет связи с сервером</b><span>Повторю запрос автоматически.</span></div>';
  else if(!st.loaded) html='<div class="state">Загружаю данные ленты…</div>'+'<div class="skeleton-card" aria-hidden="true"></div>'.repeat(4);
  else{
    const feedFights=sortFeedList((st.active||[]).filter(o=>(!darkExcluded||!o.dark)&&inFeed(o)&&eventKind(o)==='f')),
      feedGangs=sortFeedList(wormholeMode?[]:(st.gangs||[]).filter(o=>(!darkExcluded||!o.dark)&&inFeed(o)));
    const feedCamps=sortFeedList(wormholeMode?[]:(showCamps?(st.camps||[]).filter(o=>(!darkExcluded||!o.dark)&&inFeed(o)):[]));
    const history=sortFeedList((st.ended||[]).filter(o=>(!darkExcluded||!o.dark)&&inFeed(o)&&eventKind(o)==='f'),'ended');
    const total=feedMode==='history'?history.length:feedFights.length+feedGangs.length+feedCamps.length;
    feedTotal=total;
    feedCount=feedMode==='history'?`${total} ${plural(total,'завершённый бой','завершённых боя','завершённых боёв')}`:`${total} ${plural(total,'событие','события','событий')}`;
    if(st.cached) feedCount+=' · сохранено';
    if(feedMode==='history'){
      const shown=history.slice(0,feedLimit);
      html=history.length?'<div class="list-sec">Завершённые бои</div>'+shown.map(cardEnded).join(''):'<div class="state"><b>История пока пуста</b><span>Завершённые крупные бои появятся здесь и сохранятся в кэше сервера.</span></div>';
    }else if(feedFights.length||feedGangs.length||feedCamps.length){
      const sections=[feedFights.length,feedGangs.length,feedCamps.length].filter(Boolean).length>1;
      let left=feedLimit;
      const take=arr=>{const part=arr.slice(0,Math.max(0,left));left-=part.length;return part};
      const sf=take(feedFights),sg=take(feedGangs),sc=take(feedCamps);
      html+=(sf.length?(sections?'<div class="list-sec">Бои</div>':'')+sf.map(cardFight).join(''):'')+
            (sg.length?(sections?'<div class="list-sec">Ганги</div>':'')+sg.map(cardGang).join(''):'')+
            (sc.length?(sections?'<div class="list-sec">Кемпы</div>':'')+sc.map(cardCamp).join(''):'');
    }else{
      const gr=st.gang_rule||[3,40];
      html+=`<div class="state"><b>Пока тихо</b><span>Бой — от ${st.rule[0]} потерь и ${st.rule[1]} пилотов за ${st.window||15} минут.<br>Ганг — ${gr[0]}–${gr[1]} пилотов с общими киллами за ${st.gang_window||30} минут.<br>Кемп — 2+ общих атакующих и 2+ килла в одной системе за 10 минут.</span></div>`;
    }
    const hc=$('historyCount');if(hc) hc.textContent=String(history.length);
  }
  const feedEl=$('feedCount');
  document.querySelectorAll('[data-feed-mode]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.feedMode===feedMode)));
  if(feedEl){feedEl.textContent=feedCount;feedEl.title=wormholeMode?'Только бои в червоточинах, без гангов и кемпов.':feedMode==='history'?'Завершённые бои из кэша сервера.':'Активные бои, ганги и кемпы.';}
  const list=$('list'),ae=document.activeElement;
  const focusId=ae&&ae.classList&&ae.classList.contains('card')&&list.contains(ae)?ae.dataset.id:null;
  const scrollTop=list.scrollTop;
  list.innerHTML=html;
  applySparks(list);
  list.querySelectorAll('.card.is-open').forEach(hydrateKills);
  const cards=[...list.querySelectorAll('.card')],keys=new Set();
  let freshIdx=0;
  for(const el of cards){
    const key=(el.classList.contains('gang')?'g':el.classList.contains('camp')?'c':'f')+el.dataset.id;
    keys.add(key);
    if(!seenCards.has(key)){el.classList.add('card-in');el.style.animationDelay=Math.min(freshIdx++,10)*24+'ms'}
  }
  seenCards=keys;
  const moreBtn=$('feedMore');
  if(moreBtn){moreBtn.hidden=!(feedTotal>feedLimit);moreBtn.textContent=`Показать ещё (${Math.max(0,feedTotal-feedLimit)})`;}
  const newBtn=$('newEvents');
  if(newBtn){newBtn.hidden=!(newEventsCount>0&&feedMode==='active');newBtn.textContent=`Новых событий: ${newEventsCount} · показать`;}
  if(focusId){
    const el=list.querySelector(`.card[data-id="${focusId}"]`);
    if(el) el.focus({preventScroll:true});
  }
  list.scrollTop=scrollTop;
  syncLayerToggles();syncToMap();renderEdenSummary();loadStats(false);
  if(mapPopId!=null) renderMapPop();
}
function updateLegend(){
  const me=st.me||{};
  const you=me.logged_in&&me.system_id&&sys.has(+me.system_id)&&(!wormholeMode||isWormholeRegion(info(me.system_id).region||''));
  document.querySelectorAll('[data-lg-you]').forEach(el=>{el.hidden=!you});
  const main=$('legendMain'),wh=$('legendWh'),scopeMain=$('legendScopeMain'),scopeWh=$('legendScopeWh');
  if(main) main.hidden=wormholeMode;
  if(wh) wh.hidden=!wormholeMode;
  if(scopeMain) scopeMain.hidden=wormholeMode;
  if(scopeWh) scopeWh.hidden=!wormholeMode;
  const legend=$('legend');
  if(legend) legend.classList.toggle('wh-mode',wormholeMode);
}
let legendCollapsed=true;
try{const v=localStorage.getItem('zames-legend-collapsed');if(v!==null) legendCollapsed=v==='1'}catch(e){}
function syncLegendToggle(){
  const btn=$('legendToggle'),box=$('legend');
  if(btn){
    btn.setAttribute('aria-expanded',String(!legendCollapsed));
    btn.textContent=legendCollapsed?'Показать':'Скрыть';
    btn.title=legendCollapsed?'Показать легенду':'Скрыть легенду';
  }
  if(box) box.classList.toggle('is-collapsed',legendCollapsed);
}
if($('legendToggle')) $('legendToggle').addEventListener('click',()=>{
  legendCollapsed=!legendCollapsed;
  try{localStorage.setItem('zames-legend-collapsed',legendCollapsed?'1':'0')}catch(e){}
  syncLegendToggle();
});
syncLegendToggle();
function renderAuth(){
  const box=$('authBox'),me=st.me||{};
  const key=JSON.stringify([me.sso,me.logged_in,me.name,me.system_id,me.system_name,me.sec,me.full_access,me.ship&&me.ship.name]);
  if(key!==authKey){
    authKey=key;
    if(!me.sso){box.innerHTML=''}
    else if(me.logged_in){
      const hasLoc=!!me.system_id;
      const loc=hasLoc?`<b>${esc(me.system_name||me.system_id)}</b>${me.sec!=null?' '+secText(me.sec):''}`:'<b>локация неизвестна</b>';
      const ship=me.ship&&me.ship.name;
      const parts=[`Пилот: ${me.name||'пилот'}`];
      if(hasLoc) parts.push(`Система: ${me.system_name||me.system_id}${me.sec!=null?' ('+secText(me.sec)+')':''}`);
      else parts.push('Локация неизвестна');
      if(ship) parts.push(`Корабль: ${ship}`);
      const desc=parts.join(' · ');
      const title=hasLoc?desc:'Локация неизвестна';
      const access=me.full_access
        ?'<span class="access-badge full" title="Полный доступ">полный доступ</span>'
        :'<span class="access-badge" title="Базовый доступ: без статистики и расширенных данных">базовый доступ</span>';
      box.innerHTML=`<div class="pilot"><button type="button" class="pilot-btn" id="pilotBtn" data-pilot="${me.system_id||''}" title="${esc(title)}" aria-label="${esc(desc)}"${hasLoc?'':' disabled'}><span class="pilot-dot"></span><span class="pilot-name">${esc(me.name||'пилот')}</span><span class="pilot-sys">${loc}</span></button>${access}<button type="button" class="logout" id="logoutBtn">Выйти</button></div>`;
    }else{
      box.innerHTML='<a class="auth-btn" href="/auth/login">Войти через EVE</a>';
    }
  }
  updateLegend();syncUseMe();
}

let authBannerShown=false;
function focusAuthBanner(){
  const p=$('authPassword');
  if(p){try{p.focus({preventScroll:true})}catch(err){p.focus()}}
}
function syncAuthUi(){
  const me=st.me||{}, gate=$('authGate'), banner=$('authBanner'), note=$('authGateNote');
  const reportView=!!(brMode&&savedReportId);
  if(note) note.hidden=!!me.sso;
  if(!me.logged_in){
    if(gate) gate.hidden=reportView;
    if(banner) banner.hidden=true;
  }else{
    if(gate) gate.hidden=true;
    if(banner) banner.hidden=!!me.full_access||reportView;
  }
  if(banner){
    const shown=!banner.hidden;
    if(shown&&!authBannerShown) focusAuthBanner();
    authBannerShown=shown;
  }
  const btn=$('authSubmit');
  if(btn) btn.onclick=async e=>{
    e.preventDefault();
    const input=$('authPassword'), err=$('authErr');
    if(err) err.textContent='';
    try{
      const r=await fetch('/auth/darksides',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':(st.me&&st.me.csrf)||''},body:JSON.stringify({password:input?input.value:''})});
      if(!r.ok){const d=await r.json().catch(()=>({}));if(err) err.textContent=d.error||'Неверный пароль';return}
      const me2=await fetch('/api/me',{cache:'no-store'}).then(x=>x.json()).catch(()=>me);
      st.me=me2; renderAuth(); syncAuthUi();
      if(input) input.value='';
      showToast('Полный доступ получен');
      if(!st.loaded){load()}
      else{startStream();if(!sys.size) loadMap();if(!newsLoaded) loadNews();updateFeed();renderFeedError();loadStats(true)}
    }catch(e){if(err) err.textContent='Сеть недоступна'}
  };
  const lo=$('authLogout2');
  if(lo) lo.onclick=async e=>{
    e.preventDefault();
    try{await fetch('/auth/logout',{method:'POST',headers:{'X-CSRF-Token':(st.me&&st.me.csrf)||''}})}catch(err){}
    location.href='/';
  };
}
function applySparks(root){
  if(!root) return;
  root.querySelectorAll('[data-spark]').forEach(el=>{el.style.height=el.dataset.spark+'%'});
  root.querySelectorAll('[data-w]').forEach(el=>{el.style.width=el.dataset.w+'%'});
}
function statsQuery(){
  const q=new URLSearchParams();
  const region=edenStatsRegion||adv.region;
  if(region) q.set('region',region);
  if(adv.ally.trim()) q.set('ally',adv.ally.trim());
  q.set('hours',String(statsHours));
  return q.toString();
}
async function loadStats(force){
  if(statsBusy) return;
  const key=statsQuery();
  if(!force&&statsData&&statsKey===key&&Date.now()-(statsData._at||0)<30000){renderStats();return}
  statsBusy=true;
  try{
    const r=await fetch('/api/stats'+(key?'?'+key:''),{cache:'no-store'});
    if(r.status===403){statsData={locked:true,_at:Date.now()};statsKey=key}
    else if(!r.ok) throw new Error('stats '+r.status);
    else{
      const d=await r.json();
      if(statsQuery()===key) statsData={...d,_at:Date.now()};
      statsKey=key;
    }
  }catch(e){if(!statsData||statsData.locked) statsData={hours:6,starts:[],counts:[],total:0,top:[],_at:Date.now()}}
  statsBusy=false;renderStats();
}
function renderStats(){
  const box=$('statsChart');if(!box) return;
  const d=statsData;if(!d) return;
  box.hidden=false;
  const bars=$('statsBars'),topEl=$('statsTop'),locked=$('statsLocked');
  if(d.locked){
    if(locked) locked.hidden=false;
    if(bars){bars.hidden=true;bars.innerHTML=''}
    if(topEl) topEl.innerHTML='';
    if($('statsChartTitle')) $('statsChartTitle').textContent='Потери за период';
    if($('statsChartTotal')) $('statsChartTotal').textContent='—';
    return;
  }
  if(locked) locked.hidden=true;
  if(bars) bars.hidden=false;
  const region=edenStatsRegion||adv.region;
  const scope=[region?'регион '+region:'',adv.ally.trim()?'альянс «'+adv.ally.trim()+'»':''].filter(Boolean).join(' · ')||'вся карта';
  const hours=+d.hours||statsHours,total=+d.total||0;
  const periodLabel=hours===168?'7 дней':`${hours} ч`;
  const periodEl=$('statsPeriod');if(periodEl) periodEl.value=String(statsHours);
  renderEdenRegionOptions(region);
  $('statsChartTitle').textContent=`Потери за ${periodLabel} · ${scope}`;
  $('statsChartTotal').textContent=`${total} ${plural(total,'потеря','потери','потерь')}`;
  const counts=Array.isArray(d.counts)?d.counts:[],starts=Array.isArray(d.starts)?d.starts:[],mx=Math.max(1,...counts);
  const barsEl=$('statsBars');
  barsEl.innerHTML=counts.map((n,i)=>{
    const dt=starts[i]?new Date(starts[i]*1000):null;
    const label=dt?(hours>24?(String(dt.getUTCDate()).padStart(2,'0')+'.'+String(dt.getUTCMonth()+1).padStart(2,'0')):dt.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})):'';
    return `<i data-spark="${Math.max(4,Math.round(n/Math.max(1,mx)*100))}" title="${esc(label)}${label?': ':''}${+n||0}"></i>`;
  }).join('');
  barsEl.setAttribute('aria-label',`Потери по часам: ${counts.join(', ')}`);
  applySparks(box);
  const top=Array.isArray(d.top)?d.top:[];
  $('statsTop').innerHTML=top.length?top.map((t,i)=>`<li><span class="stats-top-n">${i+1}</span><a href="${zkUrl(t.system_id)}" target="_blank" rel="noopener noreferrer" title="Открыть ${esc(t.name)} на zKillboard">${esc(t.name)}</a><span class="stats-top-reg">${esc(t.region||'')}</span><b>${+t.kills||0}</b></li>`).join(''):'<li class="stats-top-empty">За выбранный период потерь нет.</li>';
}
let edenRegionSig='';
function renderEdenRegionOptions(selected){
  const sel=$('statsRegion');if(!sel) return;
  const names=new Set();
  for(const rg of regions){if(rg&&rg.name&&!isWormholeRegion(rg.name)) names.add(rg.name)}
  for(const n of Object.values(st.names||{})){if(n&&n.region&&!isWormholeRegion(n.region)) names.add(n.region)}
  if(edenStatsRegion) names.add(edenStatsRegion);
  const list=[...names].filter(Boolean).sort((a,b)=>a.localeCompare(b,'ru'));
  const sig=list.join('|');
  if(sig!==edenRegionSig){
    edenRegionSig=sig;
    sel.innerHTML='<option value="">все регионы</option>'+list.map(r=>`<option value="${esc(r)}">${esc(r)}</option>`).join('');
  }
  sel.value=selected||'';
}
function edenCapCount(ev){
  let n=0;
  const sh=ev.ships||{};
  for(const list of [sh.used,sh.lost]) for(const t of list||[]) if(roleOf(t.name,t.role)==='Капиталы') n+=+t.n||0;
  for(const s of sh.battle_sides||[]) for(const list of [s.ships_used,s.ships_lost]) for(const t of list||[]) if(roleOf(t.name,t.role)==='Капиталы') n+=+t.n||0;
  return n;
}
function renderEdenSummary(){
  const extra=$('edenLiveExtra'),regBox=$('edenRegions'),evBox=$('edenTopEvents'),hourBox=$('edenHour');
  if(!extra&&!regBox&&!evBox&&!hourBox) return;
  const fights=kind==='gang'?[]:(st.active||[]).filter(f=>eventOk(f));
  const gangs=kind==='fight'?[]:(st.gangs||[]).filter(q=>eventOk(q));
  const camps=kind==='all'?(st.camps||[]).filter(c=>eventOk(c)):[];
  const all=[...fights,...gangs,...camps];
  const livePilots=all.reduce((a,o)=>a+(+o.pilots||0),0);
  const liveIsk=all.reduce((a,o)=>a+(+o.isk||0),0);
  const liveCaps=all.reduce((a,o)=>a+edenCapCount(o),0);
  if(extra) extra.innerHTML=`<div class="eden-mini"><span>Пилоты в событиях</span><b>${livePilots}</b></div><div class="eden-mini"><span>Ущерб в событиях</span><b>${isk(liveIsk)} ISK</b></div><div class="eden-mini"><span>Капиталы в событиях</span><b>${liveCaps}</b></div>`;
  const heatOk=kind==='gang'?[]:(heatList()||[]).filter(h=>ok(h[0]));
  const byReg={};
  for(const [id,n] of heatOk){const r=info(id).region||'вне карты';byReg[r]=(byReg[r]||0)+n}
  const topReg=Object.entries(byReg).sort((a,b)=>b[1]-a[1]).slice(0,7);
  if(regBox) regBox.innerHTML=topReg.length?topReg.map(([r,n])=>r==='вне карты'?`<div class="eden-row"><span class="eden-row-name">${esc(r)}</span><b>${n}</b></div>`:`<button type="button" class="eden-row" data-eden-region="${esc(r)}"><span class="eden-row-name">${esc(r)}</span><b>${n}</b></button>`).join(''):'<div class="eden-empty">нет данных</div>';
  const topEv=all.slice().sort((a,b)=>(+b.isk||0)-(+a.isk||0)).slice(0,5);
  if(evBox) evBox.innerHTML=topEv.length?topEv.map(o=>{
    const k=eventKind(o),s=info(o.system_id);
    return `<button type="button" class="eden-row eden-ev" data-eden-goto="${+o.system_id||0}"><span class="card-tag tag-${k==='g'?'gang':k==='c'?'camp':'fight'}">${k==='g'?'Ганг':k==='c'?'Кемп':'Бой'}</span><span class="eden-row-name">${esc(s.name||o.system_id)}<small>${esc(s.region||'')}</small></span><span class="eden-row-stats">${+o.pilots||0} ${plural(+o.pilots||0,'пилот','пилота','пилотов')} · ${+o.kills||0} ${plural(+o.kills||0,'килл','килла','киллов')} · ${isk(o.isk)} ISK</span></button>`;
  }).join(''):'<div class="eden-empty">нет активных событий</div>';
  if(hourBox){
    const hr=st.hour||{};
    if(!hr.kills){hourBox.hidden=true;hourBox.innerHTML=''}
    else{
      const topShip=topShipText(hr.top_ships,3),allies=hr.top_allies||[],b=hr.biggest||{};
      const chg=hr.kills_change==null?'':`${hr.kills_change>0?'+':''}${hr.kills_change}% к прошлому часу`;
      hourBox.hidden=false;
      hourBox.innerHTML=`<h3>За последний час</h3><div class="eden-hour-grid"><div><span>Киллы</span><b>${+hr.kills||0}</b></div><div><span>Ущерб</span><b>${isk(hr.isk)} ISK</b></div>${chg?`<div><span>Изменение</span><b>${esc(chg)}</b></div>`:''}</div>${b&&+b.isk>0?`<div class="eden-hour-line"><span>Самая дорогая потеря часа:</span> <b>${esc(b.ship||'—')}</b> · ${isk(b.isk)} ISK · ${esc(b.system||info(+b.system_id||0).name||'')}</div>`:''}${topShip?`<div class="eden-hour-line"><span>Чаще гибнут:</span> ${esc(topShip)}</div>`:''}${allies.length?`<div class="eden-hour-line"><span>Больше всех теряют:</span> ${allies.slice(0,3).map(a=>`${esc(a.name)} ×${+a.n||0}`).join(' · ')}</div>`:''}`;
    }
  }
}
const edenPopEl=$('edenPop'),edenBtnEl=$('edenBtn');
function openEden(pin){
  clearTimeout(edenHideT);
  const pop=$('edenPop'),btn=$('edenBtn');if(!pop||!btn) return;
  if(pin) edenPinned=true;
  pop.hidden=false;btn.setAttribute('aria-expanded','true');
  renderEdenSummary();renderStats();
  if(!statsData) loadStats(false);
}
function closeEden(){
  clearTimeout(edenHideT);edenPinned=false;
  const pop=$('edenPop'),btn=$('edenBtn');if(!pop||!btn) return;
  pop.hidden=true;btn.setAttribute('aria-expanded','false');
}
function scheduleEdenClose(){
  clearTimeout(edenHideT);if(edenPinned) return;
  edenHideT=setTimeout(()=>{if(!edenPinned) closeEden()},220);
}
if(edenBtnEl&&edenPopEl){
  edenBtnEl.addEventListener('mouseenter',()=>openEden(false));
  edenBtnEl.addEventListener('mouseleave',scheduleEdenClose);
  edenPopEl.addEventListener('mouseenter',()=>clearTimeout(edenHideT));
  edenPopEl.addEventListener('mouseleave',scheduleEdenClose);
  edenBtnEl.addEventListener('focus',()=>openEden(false));
  edenBtnEl.addEventListener('blur',scheduleEdenClose);
  edenPopEl.addEventListener('focusin',()=>clearTimeout(edenHideT));
  edenPopEl.addEventListener('focusout',scheduleEdenClose);
  edenBtnEl.addEventListener('click',e=>{
    e.preventDefault();
    if(!edenPopEl.hidden&&edenPinned) closeEden();else openEden(true);
  });
  edenBtnEl.addEventListener('keydown',e=>{
    if(e.key==='Enter'||e.key===' '){e.preventDefault();if(!edenPopEl.hidden&&edenPinned) closeEden();else openEden(true)}
    else if(e.key==='Escape'&&!edenPopEl.hidden){e.preventDefault();e.stopPropagation();closeEden()}
  });
  const ednClose=$('edenClose');if(ednClose) ednClose.addEventListener('click',e=>{e.preventDefault();closeEden()});
  document.addEventListener('pointerdown',e=>{
    if(edenPopEl.hidden) return;
    if(!edenBtnEl.contains(e.target)&&!edenPopEl.contains(e.target)) closeEden();
  });
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!edenPopEl.hidden){closeEden()}
  });
}
if(edenPopEl) edenPopEl.addEventListener('click',e=>{
  const reg=e.target.closest('[data-eden-region]');
  if(reg){
    e.preventDefault();const r=reg.getAttribute('data-eden-region')||'';
    adv.region=r;if($('fRegion')) $('fRegion').value=r;
    edenStatsRegion='';panel();requestDraw();loadStats(true);renderEdenSummary();
    return;
  }
  const go=e.target.closest('[data-eden-goto]');
  if(go){
    e.preventDefault();const id=+go.getAttribute('data-eden-goto')||0;
    closeEden();if(!id) return;
    if(sys.has(id)) flyTo(id);
    if(!focusFeedSystem(id,true,'center')){selectCard(id,false);panel()}
    requestDraw();
  }
});
function renderRegionOptions(){
  const sel=$('fRegion');if(!sel) return;
  const names=new Set();
  for(const rg of regions){if(rg&&rg.name) names.add(rg.name)}
  for(const n of Object.values(st.names||{})){if(n&&n.region) names.add(n.region)}
  if(adv.region) names.add(adv.region);
  const list=[...names].filter(Boolean);
  list.sort(wormholeMode?((a,b)=>whClassSort(a,b)||a.localeCompare(b,'ru')):((a,b)=>a.localeCompare(b,'ru')));
  sel.innerHTML='<option value="">все</option>'+list.map(r=>{
    const label=wormholeMode?whClassTip(r):r,note=wormholeMode?label.split('·').slice(1).join('·').trim():'';
    return `<option value="${esc(r)}"${wormholeMode?` title="${esc(label)}"`:''}>${esc(r)}${note?` — ${esc(note)}`:''}</option>`;
  }).join('');
  sel.value=adv.region;
}
const ISK_OPTS=[0,100000000,1000000000,10000000000,100000000000];
const ISK_LABELS=['любой','от 100 млн','от 1 млрд','от 10 млрд','от 100 млрд'];
function rangeFill(el){const min=+el.min||0,max=+el.max||1;el.style.setProperty('--fill',(clamp((+el.value-min)/(max-min),0,1)*100).toFixed(1)+'%')}
function syncAdvLabels(){
  if($('oPilots')) $('oPilots').textContent=adv.pilots>0?`от ${adv.pilots}`:'любое';
  if($('oKills')) $('oKills').textContent=adv.kills>0?`от ${adv.kills}`:'любое';
  if($('oIsk')) $('oIsk').textContent=ISK_LABELS[Math.max(0,ISK_OPTS.indexOf(adv.isk||0))]||ISK_LABELS[0];
  if($('oPeriod')) $('oPeriod').textContent=periodShort(adv.heat);
}
let shipOptionsSig='';
function addShipsTo(set,o){
  const sh=(o&&o.ships)||{},lists=[sh.lost,sh.used];
  for(const side of sh.battle_sides||[]) lists.push(side.ships_lost,side.ships_used);
  for(const list of lists) for(const t of list||[]){const name=String((t&&t.name)||'').trim();if(name) set.add(name)}
}
function renderShipOptions(){
  const sel=$('fShip');if(!sel) return;
  const names=new Set();if(adv.ship) names.add(adv.ship);
  for(const o of [...(st.active||[]),...(st.gangs||[]),...(st.camps||[]),...(st.ended||[])]) addShipsTo(names,o);
  const arr=[...names].sort((a,b)=>a.localeCompare(b,'ru')),sig=arr.join('\x1f');
  if(sig!==shipOptionsSig){
    shipOptionsSig=sig;
    sel.innerHTML='<option value="">любой</option>'+arr.map(n=>`<option value="${esc(n)}">${esc(n)}</option>`).join('');
  }
  sel.value=adv.ship;
}
function syncAdvInputs(){
  const fp=$('fPilots'),fk=$('fKills'),fi=$('fIsk'),fpe=$('fPeriod');
  if(fp){fp.value=String(adv.pilots||0);rangeFill(fp)}
  if(fk){fk.value=String(adv.kills||0);rangeFill(fk)}
  if(fi){fi.value=String(Math.max(0,ISK_OPTS.indexOf(adv.isk||0)));rangeFill(fi)}
  if(fpe){fpe.value=String(Math.max(0,HEAT_MIN.indexOf(adv.heat||30)));rangeFill(fpe)}
  if($('fAlly')) $('fAlly').value=adv.ally;
  if($('fCorp')) $('fCorp').value=adv.corp;
  const capBtn=$('fCapital');if(capBtn) capBtn.setAttribute('aria-pressed',String(!!adv.capital));
  const capNote=$('capNote');if(capNote) capNote.hidden=!adv.capital;
  syncLayerToggles();
  const fc=$('fCamps');if(fc) fc.checked=showCamps;
  syncAdvLabels();renderRegionOptions();renderShipOptions();
}
function syncFilterUi(){
  const n=activeFilterCount(),badge=$('filterCount');
  if(badge){badge.textContent=String(n);badge.hidden=n===0}
  const clear=$('clearFilter');
  if(clear) clear.hidden=false;
  const dark=$('fDark');if(dark) dark.checked=darkExcluded;
  const advN=advFilterCount(),advNote=$('advCount');
  if(advNote) advNote.textContent=advN>0?`Активно: ${advN}`:'8 условий';
  const shown=$('fShown');
  if(shown) shown.textContent=n===0?(darkExcluded?'Фильтры не заданы · DarkSide скрыт':'Фильтры не заданы'):(n===1?'Активен 1 фильтр':`Активно фильтров: ${n}`);
}
function updateOriginChip(){
  const chip=$('originChip'),badge=$('filterBadge'),rad=$('radius'),out=$('radiusOut'),note=$('radiusNote');
  if(rad){if(+rad.value!==radius) rad.value=String(radius);rangeFill(rad)}
  if(out) out.textContent=radius>0?String(radius):'∞';
  if(note) note.hidden=!(radius>0&&!origin);
  syncFilterUi();
  if(!origin){
    chip.hidden=true;
    const n=activeFilterCount();
    badge.hidden=n===0;
    if(n) badge.textContent=`Фильтров: ${n}`;
    return;
  }
  const s=info(origin);
  const rtxt=radius>0?`не дальше ${radius} ${plural(radius,'прыжка','прыжков','прыжков')}`:'вся карта';
  chip.hidden=false;
  chip.innerHTML=`<span>Отсчёт:</span><b>${esc(s.name)}</b><span>· ${esc(secText(s.sec))} · ${rtxt}</span><button type="button" class="chip-x" data-clear-origin aria-label="Сбросить точку отсчёта" title="Сбросить"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg></button>`;
  badge.hidden=false;badge.textContent=`${s.name} · ${radius>0?'≤ '+radius+' пр.':'вся карта'}`;
}

const search=$('search'),suggestEl=$('suggest'),radiusEl=$('radius');
function syncSuggestAria(){
  const open=!suggestEl.hidden&&sugList.length>0;
  search.setAttribute('aria-expanded',String(open));
  if(open){
    const act=suggestEl.querySelector('.sug-item.active');
    if(act) search.setAttribute('aria-activedescendant',act.id);
  }else search.removeAttribute('aria-activedescendant');
}
function hideSuggest(blur){
  suggestEl.hidden=true;sugList=[];sugIdx=0;syncSuggestAria();
  if(blur&&document.activeElement===search) search.blur();
}
const SUG_TYPES={f:'Бой',g:'Ганг',c:'Кемп'};
function renderSuggest(){
  if(!sys.size){hideSuggest();return}
  const q=search.value.trim().toLowerCase();
  if(!q){hideSuggest();return}
  const res=[];
  for(const s of sys.values()){
    const n=s.name.toLowerCase(),idx=n.indexOf(q);
    if(idx>=0) res.push([n===q?0:idx===0?1:2,{t:'sys',id:s.id,s}]);
  }
  const evSeen=new Set();
  const addEv=(o,type)=>{
    const sid=+o.system_id,key=type+sid;if(evSeen.has(key)) return;
    const s=info(sid),sn=(s.name||'').toLowerCase(),rn=(s.region||'').toLowerCase();
    if(sn.includes(q)||rn.includes(q)){evSeen.add(key);res.push([sn===q?0.5:3,{t:'ev',id:sid,type,s}])}
  };
  if(kind!=='gang') for(const f of st.active||[]) if(eventOk(f)) addEv(f,'f');
  if(kind!=='fight') for(const g of st.gangs||[]) if(eventOk(g)) addEv(g,'g');
  if(kind==='all') for(const c of st.camps||[]) if(eventOk(c)) addEv(c,'c');
  const allies=new Map(),corps=new Map();
  for(const o of [...(st.active||[]),...(st.gangs||[]),...(st.camps||[])]){
    for(const a of eventAlliances(o)) if(a&&a.name) allies.set(a.name,true);
    for(const c of eventCorps(o)) if(c&&c.name) corps.set(c.name,true);
  }
  for(const name of allies.keys()){const n=name.toLowerCase();if(n.includes(q)) res.push([n===q?0.7:4,{t:'ally',name}])}
  for(const name of corps.keys()){const n=name.toLowerCase();if(n.includes(q)) res.push([n===q?0.8:4,{t:'corp',name}])}
  const label=it=>it.t==='sys'?it.s.name:it.t==='ev'?it.s.name+it.type:(it.name||'');
  res.sort((a,b)=>a[0]-b[0]||label(a[1]).localeCompare(label(b[1])));
  sugList=res.slice(0,8).map(x=>x[1]);
  if(sugIdx>=sugList.length) sugIdx=Math.max(0,sugList.length-1);
  if(!sugList.length){sugIdx=0;suggestEl.innerHTML='<div class="sug-empty">Ничего не найдено</div>';suggestEl.hidden=false;syncSuggestAria();return}
  suggestEl.innerHTML=sugList.map((it,i)=>{
    let inner='';
    if(it.t==='sys'){
      const s=it.s;
      inner=`<span class="sec ${secClass(s.sec)}">${secText(s.sec)}</span><span>${esc(s.name)}</span><span class="sug-region">${esc(s.region||'')}</span>`;
    }else if(it.t==='ev'){
      inner=`<span class="sug-badge sug-${it.type}">${SUG_TYPES[it.type]||'Событие'}</span><span>${esc(it.s.name)}</span><span class="sug-region">${esc(it.s.region||'')}</span>`;
    }else{
      inner=`<span class="sug-badge sug-${it.t}">${it.t==='ally'?'Альянс':'Корп'}</span><span>${esc(it.name)}</span><span class="sug-region">фильтр</span>`;
    }
    return `<div id="sug-${i}" role="option" tabindex="-1" aria-selected="${i===sugIdx}" class="sug-item${i===sugIdx?' active':''}" data-sug="${i}">${inner}</div>`;
  }).join('');
  suggestEl.hidden=false;
  syncSuggestAria();
}
function pickOrigin(id){
  id=+id;const s=sys.get(id);if(!s) return;
  origin=id;selected=id;search.value=s.name;hideSuggest();
  applyRadius();flyTo(id);panel();markFlash(id);
}
function pickSuggestion(it){
  if(!it) return;
  if(it.t==='sys'){pickOrigin(it.id);return}
  if(it.t==='ev'){
    hideSuggest();if(document.activeElement===search) search.blur();
    if(!focusFeedSystem(it.id,true,'center')){selected=it.id;markFlash(it.id);panel()}
    if(sys.has(it.id)) flyTo(it.id);
    openMapPop(it.id,cv.clientWidth/2,cv.clientHeight/2);
    return;
  }
  if(it.t==='ally'||it.t==='corp'){
    if(it.t==='ally') adv.ally=it.name; else adv.corp=it.name;
    syncAdvInputs();hideSuggest();if(document.activeElement===search) search.blur();
    panel();requestDraw();
    showToast(`${it.t==='ally'?'Альянс':'Корпорация'} «${it.name}» в фильтре`);
  }
}
function applyRadius(){
  const n=clamp(parseInt(radiusEl.value,10)||0,0,60);
  radius=n;dist=null;
  if(origin&&radius>0){
    dist=new Map([[origin,0]]);const q=[origin];
    for(let h=0;h<q.length;h++){
      const u=q[h],du=dist.get(u);
      if(du>=radius) continue;
      for(const v of adj.get(u)||[]){
        if(!dist.has(v)){dist.set(v,du+1);q.push(v)}
      }
    }
  }
  updateOriginChip();panel();requestDraw();
}
function clearFilter(){
  origin=null;radius=0;dist=null;selected=null;search.value='';radiusEl.value='0';hideSuggest();
  darkExcluded=true;showCamps=true;
  kind='all';secSet.clear();
  adv.pilots=0;adv.kills=0;adv.isk=0;adv.region='';adv.ally='';adv.corp='';adv.ship='';adv.heat=30;adv.capital=false;
  syncAdvInputs();
  updateOriginChip();panel();requestDraw();
}
function applyUrlState(){
  if(['active','history'].includes(initialParams.fd)) feedMode=initialParams.fd;
  const hp=parseInt(initialParams.hp,10);if([6,24,168].includes(hp)) statsHours=hp;
  if(['all','fight','gang'].includes(initialParams.k)) kind=initialParams.k;
  secSet=new Set();
  if(initialParams.sec&&!String(initialParams.sec).includes('all')){
    for(const s of String(initialParams.sec).split(',')){if(['high','low','null'].includes(s)) secSet.add(s)}
  }
  const mp=parseInt(initialParams.mp,10);adv.pilots=Number.isFinite(mp)&&mp>0?Math.min(mp,60):0;
  const mk=parseInt(initialParams.mk,10);adv.kills=Number.isFinite(mk)&&mk>0?Math.min(mk,50):0;
  const mi=parseFloat(initialParams.mi);adv.isk=[100000000,1000000000,10000000000,100000000000].includes(mi)?mi:0;
  const hr=parseInt(initialParams.hr,10);adv.heat=HEAT_MIN.includes(hr)?hr:30;
  adv.region=initialParams.rg||'';
  adv.ally=String(initialParams.al||'').slice(0,60);
  adv.corp=String(initialParams.cr||'').slice(0,60);
  adv.ship=String(initialParams.sh||'').slice(0,80);
  adv.capital=initialParams.cap==='1';
  showCamps=initialParams.cp!=='0';
  syncAdvInputs();
  const r=parseInt(initialParams.r,10);
  radius=Number.isFinite(r)&&r>0?Math.min(60,r):0;
  radiusEl.value=String(radius);
  const o=parseInt(initialParams.o,10);
  if(Number.isFinite(o)&&sys.has(o)){origin=o;const s=sys.get(o);search.value=s.name}
  const sid=parseInt(initialParams.s,10);
  if(Number.isFinite(sid)&&sys.has(sid)) selected=sid;
  pendingShare=(initialParams.share==='1'||initialParams.br==='1')&&selected!=null;
  pendingShareTries=0;
  darkExcluded=initialParams.nd!=='1';
  const hasFilters=!!(!darkExcluded||origin||radius>0||(!wormholeMode&&kind!=='all')||secSet.size||adv.pilots||adv.kills||adv.isk||adv.region||adv.ally.trim()||adv.corp.trim()||adv.ship.trim()||adv.capital||!showCamps||adv.heat!==30);
  applyRadius();
  if(hasFilters) setFilterOpen(true,false,false);
  panel();requestDraw();
  openPendingShare();
}
function schedulePendingShare(){
  if(pendingShareTimer) return;
  pendingShareTimer=setTimeout(()=>{pendingShareTimer=null;openPendingShare()},350);
}
function eventAnywhere(id){
  id=+id||0;
  const lists=[st.active,st.gangs,st.camps,st.ended];
  for(const list of lists){const ev=(list||[]).find(o=>+o.system_id===id);if(ev) return ev}
  return null;
}
function openPendingShare(){
  if(brMode){openBattleReportPage();return}
  if(!pendingShare||selected==null) return;
  const id=+selected;
  if(!st.loaded){if(pendingShareTries++<20) schedulePendingShare();else pendingShare=false;return}
  let card=cardForSelection(id);
  if(!card&&(st.ended||[]).some(e=>+e.system_id===id&&inFeed(e))&&feedMode!=='history'){feedMode='history';panel();card=cardForSelection(id)}
  if(!card){
    // Событие есть в данных, но, возможно, скрыто фильтрами или ушло в другую секцию ленты — снимаем преграды.
    const ev=eventAnywhere(id);
    if(ev){
      let changed=false;
      if(ev.dark&&darkExcluded){darkExcluded=false;changed=true}
      if(eventKind(ev)==='g'&&kind==='fight'){kind='all';changed=true}
      if(eventKind(ev)==='c'&&kind!=='all'){kind='all';changed=true}
      if(!showCamps&&eventKind(ev)==='c'){showCamps=true;changed=true}
      const inActive=(st.active||[]).some(e=>+e.system_id===id)||(st.gangs||[]).some(e=>+e.system_id===id)||(st.camps||[]).some(e=>+e.system_id===id);
      if(inActive&&feedMode!=='active'){feedMode='active';changed=true}
      if(changed){panel();card=cardForSelection(id)}
      if(!card){
        adv.pilots=adv.kills=0;adv.isk=0;adv.region='';adv.ally='';adv.corp='';adv.ship='';adv.capital=false;
        secSet=new Set();darkExcluded=false;showCamps=true;kind='all';
        syncAdvInputs();panel();card=cardForSelection(id);
      }
    }
  }
  if(card){
    pendingShare=false;pendingShareTries=0;
    selectCard(id,true);flyTo(id);
    if(initialParams.br==='1') document.title=`Battle report — ${info(id).name||id}`;
    return;
  }
  if(pendingShareTries++<20){schedulePendingShare();return}
  pendingShare=false;pendingShareTries=0;
  showToast(initialParams.br==='1'?'Battle report недоступен — событие уже покинуло ленту':'Событие не найдено в ленте');
}
function syncModeUi(){
  document.body.classList.toggle('wh-mode',wormholeMode);
  const banner=$('whBanner'),whPanel=$('whSearchPanel');
  if(banner) banner.hidden=!wormholeMode;
  if(whPanel) whPanel.hidden=false;
  syncWhTimeline();
  document.querySelectorAll('[data-mode-link]').forEach(a=>{
    if((a.dataset.modeLink==='wormhole')===wormholeMode) a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  });
  const gangBtn=document.querySelector('[data-kind="gang"]');
  if(gangBtn) gangBtn.disabled=wormholeMode;
  const fc=$('fCamps');
  if(fc) fc.disabled=wormholeMode;
  if(wormholeMode&&kind!=='fight') kind='fight';
  if(wormholeMode&&whTimelineEl){
    if(!sys.size) whTimelineEl.innerHTML='<div class="wh-empty">Карта загружается…</div>';
    else if(whSelectedId==null) whTimelineEl.innerHTML='<div class="wh-empty">Выберите систему в поиске.</div>';
  }
  updateLegend();syncLayerToggles();syncFilterUi();
}
const whSearchEl=$('whSearch'),whSuggestEl=$('whSuggest'),whTimelineEl=$('whTimeline');
let whSug=[],whSugIdx=0,whSelectedId=null,whKills=[],whKillsKey='',whKillsAt=0,whTimer=null;
function whSystems(){return [...sys.values()].filter(s=>!wormholeMode||s.wh)}
function whSyncAria(){
  const open=!whSuggestEl.hidden&&whSug.length>0;
  whSearchEl.setAttribute('aria-expanded',String(open));
  if(open){
    const act=whSuggestEl.querySelector('.sug-item.active');
    if(act) whSearchEl.setAttribute('aria-activedescendant',act.id);
  }else whSearchEl.removeAttribute('aria-activedescendant');
}
function whHideSuggest(){
  whSuggestEl.hidden=true;whSug=[];whSugIdx=0;whSyncAria();
}
function whRenderSuggest(){
  if(!sys.size){whHideSuggest();return}
  const q=whSearchEl.value.trim().toLowerCase();
  if(!q){whHideSuggest();return}
  whSug=whSystems().filter(s=>(s.name||'').toLowerCase().includes(q)||(s.region||'').toLowerCase().includes(q)).slice(0,8);
  if(!whSug.length){
    whSuggestEl.innerHTML='<div class="sug-empty">Ничего не найдено</div>';
    whSuggestEl.hidden=false;whSyncAria();return;
  }
  whSuggestEl.innerHTML=whSug.map((s,i)=>`<div id="wh-sug-${i}" role="option" tabindex="-1" aria-selected="${i===whSugIdx}" class="sug-item${i===whSugIdx?' active':''}" data-wh-sug="${i}"><span class="sec ${secClass(s.sec)}">${secText(s.sec)}</span><span>${esc(s.name)}</span><span class="sug-region">${esc(s.region||'')}</span></div>`).join('');
  whSuggestEl.hidden=false;whSyncAria();
}
function syncWhTimeline(){
  if(!whTimelineEl) return;
  const hasQuery=!!(whSearchEl&&whSearchEl.value.trim());
  const hasSelection=whSelectedId!=null&&sys.has(whSelectedId);
  whTimelineEl.hidden=!(hasQuery||hasSelection);
}
function whPickSystem(id){
  id=+id;if(!sys.has(id)) return;
  whHideSuggest();
  whSelectedId=id;selected=id;
  whSearchEl.value=info(id).name;
  whKills=[];whKillsKey='';whKillsAt=0;
  whRenderTimeline();flyTo(id);markFlash(id);whLoadKills(id,true);
  syncWhTimeline();
  showToast(`Система ${info(id).name}`);
}
async function whLoadKills(id,force){
  id=+id;if(!id) return;
  if(whSelectedId!==id) return;
  if(!force&&whKillsKey===String(id)&&Date.now()-whKillsAt<20000){whRenderTimeline();return}
  whTimelineEl.innerHTML='<div class="wh-loading">Загружаю киллы…</div>';
  try{
    const r=await fetch('/api/system-kills?system='+id,{cache:'no-store'});
    if(!r.ok) throw new Error('kills '+r.status);
    const d=await r.json();
    whKills=Array.isArray(d.items)?d.items:[];
  }catch(e){whKills=[]}
  whKillsKey=String(id);whKillsAt=Date.now();
  if(whSelectedId===id) whRenderTimeline();
}
function whTimelineItemHtml(it){
  const link=it.href?`<a class="wh-item-link" href="${esc(it.href)}" target="_blank" rel="noopener noreferrer">${it.cls==='is-kill'?'На zKillboard':'Открыть'} ↗</a>`:'';
  const feed=it.feed?`<button type="button" class="wh-item-btn" data-wh-feed="${it.feed}">Показать в ленте</button>`:'';
  return `<div class="wh-item ${it.cls}"><div class="wh-item-top"><span class="wh-item-title">${it.title}</span><span class="wh-item-time">${it.time}</span></div><div class="wh-item-meta">${it.meta}</div>${link}${feed}</div>`;
}
function whRenderTimeline(){
  if(!whTimelineEl) return;
  const id=whSelectedId;
  if(!id||!sys.has(id)){whTimelineEl.innerHTML='<div class="wh-empty">Выберите систему в поиске.</div>';return}
  const s=info(id);
  const active=(st.active||[]).find(f=>+f.system_id===id&&eventOk(f));
  const ended=(st.ended||[]).filter(f=>+f.system_id===id&&eventOk(f)).sort((a,b)=>(+b.ended||0)-(+a.ended||0));
  const items=[];
  if(active) items.push({cls:'is-active',title:'Активный бой',meta:`${active.pilots} ${plural(active.pilots,'пилот','пилота','пилотов')} · ${active.kills} ${plural(active.kills,'потеря','потери','потерь')} · ${isk(active.isk)} ISK`,time:`идёт ${durText(active.minutes)}`,href:zkUrl(id),feed:id});
  for(const f of ended.slice(0,10)) items.push({cls:'is-ended',title:'Завершённый бой',meta:`${f.kills} ${plural(f.kills,'потеря','потери','потерь')} · ${isk(f.isk)} ISK`,time:f.ended?`завершён ${relAgo((Date.now()-f.ended)/1000)}`: 'в истории',href:zkUrl(id),feed:id});
  const kills=(whKills||[]).slice(0,10).map(k=>({cls:'is-kill',title:`Потеря: ${esc(k.ship||'корабль')}`,meta:`${esc(k.victim_alliance||'Без альянса')}${k.victim_corp?' · '+esc(k.victim_corp):''} · ${isk(k.isk)} ISK · ${k.attacker_count||0} аттакаров`,time:k.age!=null?relAgo(k.age):'',href:k.url||''}));
  const rows=items.concat(kills);
  const head=`<div class="wh-timeline-head"><b>${esc(s.name)}</b><span>${secText(s.sec)} · ${esc(s.region||'—')}</span></div>`;
  const body=rows.length?`<div class="wh-timeline-list">${rows.map(whTimelineItemHtml).join('')}</div>`: '<div class="wh-empty">Пока нет данных по этой системе.</div>';
  const foot=`<div class="wh-timeline-foot">${whKills.length?'Последние киллы обновляются автоматически':'Проверяю последние киллы…'}</div>`;
  whTimelineEl.innerHTML=head+body+foot;
}
function whStartTimer(){
  if(whTimer) clearInterval(whTimer);
  whTimer=setInterval(()=>{
    if(!wormholeMode||whSelectedId==null) return;
    if(whSearchEl&&whSearchEl.hidden) return;
    whLoadKills(whSelectedId,true);
  },30000);
}
if(whSearchEl){
  whSearchEl.addEventListener('input',()=>{whSugIdx=0;whRenderSuggest();syncWhTimeline()});
  whSearchEl.addEventListener('keydown',e=>{
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      if(!whSug.length) return;
      e.preventDefault();whSugIdx=(whSugIdx+(e.key==='ArrowDown'?1:-1)+whSug.length)%whSug.length;
      whSuggestEl.querySelectorAll('.sug-item').forEach((el,i)=>{el.classList.toggle('active',i===whSugIdx);el.setAttribute('aria-selected',i===whSugIdx)});
      whSyncAria();
    }else if(e.key==='Enter'){
      if(whSug.length){e.preventDefault();whPickSystem(whSug[whSugIdx].id)}
    }else if(e.key==='Escape'){
      if(!whSuggestEl.hidden||whSug.length){e.preventDefault();e.stopPropagation();whHideSuggest()}
    }
  });
  whSuggestEl.addEventListener('click',e=>{
    const b=e.target.closest('[data-wh-sug]');
    if(b&&whSug[+b.dataset.whSug]) whPickSystem(whSug[+b.dataset.whSug].id);
  });
  document.addEventListener('pointerdown',e=>{
    const panel=$('whSearchPanel');
    if(!panel||panel.hidden||panel.contains(e.target)) return;
    whHideSuggest();
    if(whTimelineEl) whTimelineEl.hidden=true;
    if(whSearchEl) whSearchEl.blur();
  });
  if(whSearchEl) whSearchEl.addEventListener('focus',()=>{syncWhTimeline()});
  whTimelineEl.addEventListener('click',e=>{
    const b=e.target.closest('[data-wh-feed]');
    if(!b) return;
    e.preventDefault();
    const id=+b.dataset.whFeed;
    if(focusFeedSystem(id,true,'center')){requestDraw()}
    else{selected=id;panel();requestDraw()}
  });
  whStartTimer();
}
const PRESET_KEY='zames-filter-presets-v1',PRESET_MAX=8;
function normalizeFilters(f){
  f=f&&typeof f==='object'?f:{};
  const a=f.adv&&typeof f.adv==='object'?f.adv:{};
  const iskOk=[100000000,1000000000,10000000000,100000000000].includes(+a.isk)?+a.isk:0;
  const heat=HEAT_MIN.includes(+a.heat)?+a.heat:30;
  const o=parseInt(f.origin,10),r=parseInt(f.radius,10);
  return {
    kind:['all','fight','gang'].includes(f.kind)?f.kind:'all',
    sec:(Array.isArray(f.sec)?f.sec:[]).filter(x=>['high','low','null'].includes(x)),
    darkExcluded:f.darkExcluded!==false,
    origin:Number.isFinite(o)&&o>0?o:0,
    radius:Number.isFinite(r)?clamp(r,0,60):0,
    showCamps:f.showCamps!==false,
    adv:{
      pilots:clamp(parseInt(a.pilots,10)||0,0,60),
      kills:clamp(parseInt(a.kills,10)||0,0,50),
      isk:iskOk,region:String(a.region||'').slice(0,80),
      ally:String(a.ally||'').slice(0,60),
      corp:String(a.corp||'').slice(0,60),
      ship:String(a.ship||'').slice(0,80),
      capital:!!a.capital,
      heat:heat
    }
  };
}
function filterSnapshot(){return normalizeFilters({kind,sec:[...secSet],darkExcluded,origin:origin||0,radius,showCamps,adv})}
function loadPresets(){
  try{
    const raw=JSON.parse(localStorage.getItem(PRESET_KEY)||'[]');
    if(!Array.isArray(raw)) return [];
    return raw.filter(p=>p&&typeof p.name==='string'&&p.name.trim()).slice(0,PRESET_MAX)
      .map(p=>({name:p.name.trim().slice(0,32),filters:normalizeFilters(p.filters)}));
  }catch(e){return []}
}
function savePresets(list){try{localStorage.setItem(PRESET_KEY,JSON.stringify(list.slice(0,PRESET_MAX)))}catch(e){}}
function setPresetNote(text){const el=$('presetNote');if(el) el.textContent=text||''}
function renderPresets(){
  const list=$('presetList');if(!list) return;
  const presets=loadPresets();
  if(!presets.length){list.innerHTML='<span class="preset-empty">Сохранённых наборов пока нет.</span>';return}
  list.innerHTML=presets.map((p,i)=>`<span class="preset-chip"><button type="button" class="preset-apply" data-preset-apply="${i}" title="Применить пресет ${esc(p.name)}">${esc(p.name)}</button><button type="button" class="preset-del" data-preset-del="${i}" aria-label="Удалить пресет ${esc(p.name)}" title="Удалить">×</button></span>`).join('');
}
function savePreset(){
  const input=$('presetName');if(!input) return;
  const name=input.value.trim().slice(0,32);
  if(!name){setPresetNote('Введите название пресета');input.focus();return}
  const list=loadPresets(),idx=list.findIndex(p=>p.name.toLowerCase()===name.toLowerCase());
  if(idx>=0) list[idx]={name,filters:filterSnapshot()};
  else{
    if(list.length>=PRESET_MAX){setPresetNote(`Можно сохранить не больше ${PRESET_MAX} пресетов`);return}
    list.push({name,filters:filterSnapshot()});
  }
  savePresets(list);input.value='';renderPresets();setPresetNote(`Сохранён пресет «${name}»`);
}
function applyFilterState(f){
  const p=normalizeFilters(f);
  kind=p.kind;secSet=new Set(p.sec);darkExcluded=p.darkExcluded;showCamps=p.showCamps;
  Object.assign(adv,p.adv);
  radius=p.radius;dist=null;
  if(p.origin&&sys.has(p.origin)){origin=p.origin;search.value=info(p.origin).name;selected=p.origin}
  else{origin=null;search.value='';selected=null}
  if(radiusEl) radiusEl.value=String(radius);
  syncAdvInputs();updateOriginChip();applyRadius();
}
function applyPreset(index){
  const p=loadPresets()[index];if(!p) return;
  applyFilterState(p.filters);setPresetNote(`Применён пресет «${p.name}»`);panel();requestDraw();
}
function deletePreset(index){
  const list=loadPresets();if(index<0||index>=list.length) return;
  const name=list[index].name;list.splice(index,1);savePresets(list);renderPresets();setPresetNote(`Удалён пресет «${name}»`);
}

function renderHelp(){
  const r=st.rule||[10,20],gr=st.gang_rule||[3,40],win=st.window||15,gwin=st.gang_window||30;
  const box=$('helpBox');if(!box) return;
  const versions=[
    ['2.6 — Установка с прогрессом и порядок в настройках','Установщик и обновление показывают прогресс-бар вместо длинного списка строк; подпись под лентой больше не перекрывается плавающей кнопкой «К карте»; тема оформления осталась только в шапке; в настройках появился выбор языка интерфейса и сброс списка отслеживаемых систем.'],
    ['2.5 — Подробные карточки и карта','В карточках и на карте видны участники боя — альянсы и корпорации со ссылками на zKillboard; добавлены детали системы: секьюрити, регион, расстояние в прыжках и класс червоточины; к системе ведут прямые ссылки на zKillboard и Dotlan; последние киллы системы открываются прямо из карточек боёв, как и из карточки на карте.'],
    ['2.4 — Отзывчивые фильтры и порядок в шапке','Кнопки типа, секьюрити и сброса точки отсчёта в фильтре снова реагируют на нажатие; в разделе дополнительных условий видно, сколько условий включено; переключатель New Eden / Wormholes переехал к названию, а действия и иконки в шапке выстроены по смыслу.'],
    ['2.3 — Постоянный адрес страницы','Работа с лентой, картой и фильтрами больше не переписывает адрес в браузере: ссылка остаётся той же; отдельный адрес получают только отчёты, открываемые в новой вкладке.'],
    ['2.2 — Доступность и наблюдаемость','Окно ввода пароля DarkSide управляется с клавиатуры — фокус остаётся внутри окна; в служебных метриках /metrics виден счётчик событий аудита.'],
    ['2.1 — Надёжность ленты и хранения','Лента сама догоняет поток после сбоев и пропусков, карта продолжает обновляться; отчёты выдерживают перезапуск и перегрузку; состояние пишется на диск только при изменениях; версия и история изменений видны в справке.'],
    ['2.0 — Сохранённые отчёты, периоды и настройки','Сохраняемые ссылки Battle report, статистика за 6 ч / 24 ч / 7 дней, панель настроек, миникарта, поиск по справке, PWA-обновление и вебхуки алертов.'],
    ['1.9 — Поиск, Battle report и экспорт','Подсветка найденной системы на карте и в режиме червоточин; кликабельные пилоты, корабли, корпорации и альянсы в Battle report; экспорт PNG и JPEG; исправлено сохранение деталей киллов и урона в состоянии; справка в карточках.'],
    ['1.8 — Пилоты в Battle report и API','Пилоты с никами, иконками корпораций и кораблей; стороны рядом и в три колонки; имена пилотов через ESI с fallback на ID; дедупликация киллов, эндпоинты /api/help, /api/doctrines, /api/trends и финальный удар.'],
    ['1.7 — Battle report и меню VDS','Логотипы альянсов и корпораций, команды сторон с метриками потерь и нанесённого ущерба, кораблями в бою и полосами эффективности; меню sudo zames по разделам.'],
    ['1.6 — Справка, капиталы и единые карточки','Справка отдельным окном; фильтр «Капиталы»; клик по стороне или кораблю включает фильтр; клик по системе на карте выделяет карточку.'],
    ['1.5 — Полный экран и бегущая строка','Фильтр в полноэкранном режиме; цвета сторон и расстояния разведены с безопасностью; PLEX, Large Skill Injector, изменение ущерба, рекорд и топ альянсов.'],
    ['1.4 — Карточки флиткома','Строка ФК: расстояние в прыжках, эффективность сторон, опасность кемпа; клик по логотипу альянса ведёт на главную.'],
    ['1.3 — Кемпы и живые данные','Оценка опасности и горячий кемп; SSE; статистика за период; фильтр по альянсу и корпорации; маршрут на карте; экспорт JSON и отчёта.'],
    ['1.2 — Червоточины и тур','Режим червоточин со своей картой и поиском; таймлайн потерь; легенда; интерактивный тур.'],
    ['1.1 — Основа','Карта боёв, лента, фильтры, история, кластеры, поиск-команды, горячие клавиши, тихий режим и мобильная лента.']
  ];
  box.innerHTML=`
  <div class="help-intro">
    <div>
      <span class="help-version">Версия ${esc((meta&&meta.version)||'2.6')}</span>
      <p>Короткая карта возможностей: что означают события и как работать с картой, лентой, фильтрами и Battle report.</p>
    </div>
    <div class="help-actions"><button type="button" class="ghost-btn tour-start" id="tourStart">Начать обучение</button></div>
  </div>
  <div class="help-grid">
    <article class="help-card">
      <h3>События</h3>
      <p><b>Крупный бой</b> — от ${r[0]} потерь и ${r[1]} пилотов за ${win} мин.</p>
      <p><b>Ганг</b> — ${gr[0]}–${gr[1]} пилотов с общими киллами за ${gwin} мин.</p>
      <p><b>Кемп</b> — 2+ общих атакующих и 2+ килла за 10 минут.</p>
      <div class="help-pills"><span>Крупный бой</span><span>Ганг</span><span>Кемп</span></div>
    </article>
    <article class="help-card">
      <h3>Карта</h3>
      <p>Кольцо — активный бой, его размер растёт с числом потерь. Пятно — потери за период. Линия со стрелками — путь ганга по вратам.</p>
      <p>Секьюрити: ≥0,45 — высокий, 0–0,45 — низкий, ≤0 — нулевой. Клик по событию открывает карточку и выделяет его в ленте.</p>
    </article>
    <article class="help-card">
      <h3>Поиск систем</h3>
      <p>Начните вводить название системы или региона в поиске карты. Найденная система приближается, получает кольцо выбора и короткую пульсацию.</p>
      <p>В режиме Wormholes работает отдельный поиск: выберите систему, чтобы увидеть её таймлайн и последние киллы.</p>
    </article>
    <article class="help-card">
      <h3>Карточки и Battle report</h3>
      <p>Карточка показывает тип, расстояние, эффективность или опасность, главные цифры. В battle report есть вкладки: участники, сводка, хронология, урон, состав, графики и брифинг FC.</p>
      <p>В участниках ники пилотов, названия кораблей, корпораций и альянсов ведут на zKillboard. Иконки корпораций и логотипы альянсов тоже кликабельны.</p>
    </article>
    <article class="help-card">
      <h3>Фильтры и пресеты</h3>
      <p>Тип, безопасность, «Капиталы», радиус от точки отсчёта, пороги пилотов, потерь и ISK, период, регион, альянс, корпорация и корабль.</p>
      <p>Пресеты сохраняют набор фильтров в браузере. Клавиши: <kbd>/</kbd> — поиск, <kbd>F</kbd> — фильтры, <kbd>T</kbd> — тема, <kbd>Esc</kbd> — закрыть.</p>
    </article>
    <article class="help-card">
      <h3>Экспорт</h3>
      <p>В Battle report доступны PNG и JPEG карточки отчёта, печать, HTML, CSV, JSON и копирование ссылки или брифинга FC. Экспорт рисуется локально в браузере, без внешних сервисов.</p>
    </article>
    <article class="help-card">
      <h3>Бегущая строка и данные</h3>
      <p>Сводка, события, цены PLEX и Large Skill Injector из ESI, статус Tranquility, ущерб за час, топ альянсов, новости EVE Online и ваша система.</p>
    </article>
  </div>
  <details class="help-changelog">
    <summary>История версий</summary>
    <div class="help-changelog-list">${versions.map(([title,text])=>`<div class="help-changelog-item"><b>Версия ${esc(title)}</b><p>${esc(text)}</p></div>`).join('')}</div>
  </details>`;
  const q=helpQuery.trim().toLowerCase();
  if(q){
    let shown=0;
    box.querySelectorAll('.help-card,.help-changelog-item').forEach(el=>{
      const hit=el.textContent.toLowerCase().includes(q);
      el.hidden=!hit;
      if(hit) shown++;
    });
    if(!shown) box.insertAdjacentHTML('beforeend','<div class="help-no-results">Ничего не найдено. Попробуйте «фильтр», «отчёт», «карта» или «уведомления».</div>');
  }
}
let helpReturnFocus=null;
const helpSearchInput=$('helpSearch');
if(helpSearchInput) helpSearchInput.addEventListener('input',()=>{
  helpQuery=helpSearchInput.value||'';
  renderHelp();
});
function setHelp(open){
  const modal=$('helpModal'),back=$('helpBackdrop'),btn=$('helpBtn');
  if(!modal) return;
  open=!!open;
  if(open){
    if(modal.hidden){
      const ae=document.activeElement;
      helpReturnFocus=ae&&ae!==document.body?ae:btn;
    }
    renderHelp();
    modal.hidden=false;if(back) back.hidden=false;
    if(btn) btn.setAttribute('aria-expanded','true');
    const close=$('helpClose');
    if(close){try{close.focus({preventScroll:true})}catch(e){close.focus()}}
  }else{
    modal.hidden=true;if(back) back.hidden=true;
    if(btn) btn.setAttribute('aria-expanded','false');
    helpQuery='';if(helpSearchInput) helpSearchInput.value='';
    const ret=helpReturnFocus&&helpReturnFocus.isConnected?helpReturnFocus:btn;
    helpReturnFocus=null;
    if(ret){try{ret.focus({preventScroll:true})}catch(e){}}
  }
}
let settingsReturnFocus=null;
function syncSettings(){
  const lg=$('settingsLang');if(lg) lg.value=uiLang;
  const cw=$('settingsClearWatch');if(cw){const n=watchedSystems.size;cw.textContent=n?('Сбросить ('+n+')'):'Нет систем';cw.disabled=!n;}
  const c=$('settingsCalm');if(c){c.setAttribute('aria-pressed',String(calm));c.textContent=calm?'Меньше анимации: включено':'Меньше анимации';}
  const n=$('settingsNotify');
  if(n){
    const sup=!('Notification' in window)?'недоступно':Notification.permission==='granted'?'разрешены':Notification.permission==='denied'?'запрещены':'разрешить';
    n.textContent='Уведомления: '+sup;
    n.disabled=!('Notification' in window)||Notification.permission==='denied';
  }
  const v=$('settingsVersion');if(v) v.textContent=meta?('Версия '+(meta.version||'2.6')):'Версия 2.6';
}
function setSettings(open){
  const modal=$('settingsModal'),back=$('settingsBackdrop'),btn=$('settingsBtn');
  if(!modal) return;
  open=!!open;
  if(open){
    if(modal.hidden){
      const ae=document.activeElement;
      settingsReturnFocus=ae&&ae!==document.body?ae:btn;
    }
    syncSettings();
    modal.hidden=false;if(back) back.hidden=false;
    if(btn) btn.setAttribute('aria-expanded','true');
    const close=$('settingsClose');
    if(close){try{close.focus({preventScroll:true})}catch(e){close.focus()}}
  }else{
    modal.hidden=true;if(back) back.hidden=true;
    if(btn) btn.setAttribute('aria-expanded','false');
    const ret=settingsReturnFocus&&settingsReturnFocus.isConnected?settingsReturnFocus:btn;
    settingsReturnFocus=null;
    if(ret){try{ret.focus({preventScroll:true})}catch(e){}}
  }
}
async function loadMeta(){
  try{
    const r=await fetch('/api/meta',{cache:'no-cache'});
    if(!r.ok) return;
    const d=await r.json();
    if(d&&typeof d==='object') meta=d;
  }catch(e){}
  syncSettings();
  if($('helpModal')&&!$('helpModal').hidden) renderHelp();
}
if($('settingsBtn')) $('settingsBtn').addEventListener('click',()=>setSettings($('settingsModal').hidden));
function reportUtcInputValue(ms){const d=new Date(ms);return d.toISOString().slice(0,16)}
function reportAvailableRangeText(){const now=Date.now(),from=new Date(now-6*3600e3);return 'Доступный диапазон (UTC): '+from.toISOString().slice(0,16).replace('T',' ')+' — '+new Date(now).toISOString().slice(0,16).replace('T',' ')}
if($('customReportBtn')) $('customReportBtn').addEventListener('click',()=>reportModalSetOpen(true));
(function(){
  const inp=$('reportSystem'), box=$('reportSuggest');
  if(!inp||!box) return;
  const hide=()=>{box.hidden=true;box.innerHTML=''};
  const update=()=>{
    const q=inp.value.trim().toLowerCase();
    if(!q){hide();return}
    const hits=[...sys].filter(([id,s])=>{const n=String(s&&s.name||'').toLowerCase();return n.startsWith(q)||n.includes(q)}).slice(0,8);
    if(!hits.length){hide();return}
    box.innerHTML=hits.map(([id,s])=>`<button type="button" role="option" class="report-sug" data-sid="${id}">${esc(s.name)}</button>`).join('');
    box.hidden=false;
  };
  inp.addEventListener('input',update);
  inp.addEventListener('focus',()=>{if(inp.value.trim()) update()});
  document.addEventListener('click',e=>{
    const b=e.target.closest('.report-sug');
    if(!b) return;
    inp.value=b.textContent.trim();
    hide();
  });
  document.addEventListener('click',e=>{if(!e.target.closest('#reportModal')) hide()});
})();
['reportSystem','reportStart','reportEnd'].forEach(id=>{const el=$(id);if(el) el.addEventListener('input',()=>{const st=$('reportStatus');if(st) st.textContent=reportAvailableRangeText()})});
if($('reportClose')) $('reportClose').addEventListener('click',()=>{if($('reportModal')) $('reportModal').hidden=true});
function reportTimeToUtcIso(v){
  v=(v||'').trim();
  if(!v) return null;
  if(!/:\d{2}$/.test(v)) v+=':00';
  const d=new Date(v+'Z');
  return Number.isNaN(d.getTime())?null:d.toISOString();
}
function reportModalSetOpen(open){
  const modal=$('reportModal');if(!modal) return;
  modal.hidden=!open;
  if(open){
    const sysIn=$('reportSystem'), stIn=$('reportStart'), enIn=$('reportEnd'), status=$('reportStatus');
    if(sysIn&&!sysIn.value) sysIn.focus();
    if(stIn&&!stIn.value) stIn.value=reportUtcInputValue(Date.now()-3600e3);
    if(enIn&&!enIn.value) enIn.value=reportUtcInputValue(Date.now());
    if(status) status.textContent=reportAvailableRangeText();
  }
}
let reportsReturnFocus=null;
function setReports(open){
  const modal=$('reportsModal'),back=$('reportsBackdrop'),btn=$('reportsBtn');
  if(!modal) return;
  open=!!open;
  if(open){
    const ae=document.activeElement;
    reportsReturnFocus=ae&&ae!==document.body?ae:btn;
    modal.hidden=false;if(back) back.hidden=false;
    loadReports();
    const close=$('reportsClose');if(close){try{close.focus({preventScroll:true})}catch(e){close.focus()}}
  }else{
    modal.hidden=true;if(back) back.hidden=true;
    const ret=reportsReturnFocus&&reportsReturnFocus.isConnected?reportsReturnFocus:btn;
    reportsReturnFocus=null;
    if(ret){try{ret.focus({preventScroll:true})}catch(e){}}
  }
}
let reportsCache=[],reportsTtl=30,reportsQuery='',reportsFilter='all';
function isCustomReport(it){return !!(it&&(it.custom||it.manual||it.kind==='c'))}
function renderReports(){
  const box=$('reportsList');if(!box) return;
  const all=reportsCache,q=reportsQuery.trim().toLowerCase();
  const list=all.filter(it=>{
    if(reportsFilter==='custom'&&!isCustomReport(it)) return false;
    if(!q) return true;
    const hay=[it.title,it.name,it.notes,it.id,isCustomReport(it)?'свой':'бой',it.kind==='g'?'ганг':''].filter(Boolean).join(' ').toLowerCase();
    return hay.includes(q);
  });
  document.querySelectorAll('[data-reports-filter]').forEach(b=>b.setAttribute('aria-pressed',String((b.getAttribute('data-reports-filter')||'all')===reportsFilter)));
  const cnt=$('reportsCount');
  if(cnt) cnt.textContent=all.length?`Отчётов: ${list.length===all.length?all.length:list.length+' из '+all.length} · хранение ${reportsTtl} дн.`:`Хранение ${reportsTtl} дн.`;
  if(!all.length){box.innerHTML='<div class="br-empty">Сохранённых отчётов пока нет.</div>';return}
  if(!list.length){box.innerHTML=`<div class="br-empty">${reportsFilter==='custom'&&!q?'Своих отчётов пока нет.':'Ничего не найдено.'}</div>`;return}
  box.innerHTML=list.map(it=>{
    const custom=isCustomReport(it);
    const when=it.updated?new Date(+it.updated*1000).toISOString().slice(0,16).replace('T',' '):'—';
    const kindTxt=custom?'Свой':it.kind==='g'?'Ганг':'Бой';
    const meta=[it.name||'',it.kills?`${it.kills} ${plural(it.kills,'килл','килла','киллов')}`:'',it.isk?isk(it.isk)+' ISK':''].filter(Boolean).join(' · ');
    const notes=it.notes?`<span class="reports-item-notes">${esc(it.notes)}</span>`:'';
    return `<a class="reports-item" href="/r/${encodeURIComponent(it.id)}"><span class="reports-item-main"><b>${esc(it.title||it.name||'Battle report')}</b>${it.live?'<span class="reports-live">живой</span>':''}<span class="reports-item-meta">${esc(meta||'—')}</span>${notes}</span><span class="reports-item-side"><span class="reports-kind${custom?' is-custom':''}">${kindTxt}</span><span class="reports-item-time">${when}</span>${it.shared?'<span class="reports-shared">ссылка</span>':''}</span></a>`;
  }).join('');
}
async function loadReports(){
  const box=$('reportsList');if(!box) return;
  box.innerHTML='<div class="br-empty">Загружаю…</div>';
  try{
    const r=await fetch('/api/reports',{cache:'no-store'});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){
      if(r.status===401||r.status===403) box.innerHTML='<div class="br-empty">Нужен полный доступ</div>';
      else box.innerHTML='<div class="br-empty">Не удалось загрузить отчёты</div>';
      return;
    }
    reportsCache=Array.isArray(d.reports)?d.reports:[];
    reportsTtl=d.ttl_days||30;
    renderReports();
  }catch(e){box.innerHTML='<div class="br-empty">Ошибка сети</div>'}
}
if($('reportsBtn')) $('reportsBtn').addEventListener('click',()=>setReports(true));
if($('reportsClose')) $('reportsClose').addEventListener('click',()=>setReports(false));
if($('reportsBackdrop')) $('reportsBackdrop').addEventListener('click',()=>setReports(false));
if($('reportsRefresh')) $('reportsRefresh').addEventListener('click',()=>loadReports());
if($('reportsNew')) $('reportsNew').addEventListener('click',()=>{setReports(false);if($('customReportBtn')) $('customReportBtn').click()});
document.querySelectorAll('[data-reports-filter]').forEach(b=>b.addEventListener('click',()=>{
  reportsFilter=b.getAttribute('data-reports-filter')||'all';renderReports();
}));
if($('reportsSearch')) $('reportsSearch').addEventListener('input',e=>{reportsQuery=e.target.value||'';renderReports()});
document.addEventListener('keydown',e=>{
  const m=$('reportsModal');
  if(!m||m.hidden) return;
  if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();setReports(false);return}
  if(e.key==='Tab'){
    const f=[...m.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')].filter(el=>!el.disabled&&!el.hidden&&el.offsetParent!==null);
    if(f.length){
      e.stopImmediatePropagation();
      const first=f[0],last=f[f.length-1];
      if(e.shiftKey&&(document.activeElement===first||!m.contains(document.activeElement))){e.preventDefault();last.focus()}
      else if(!e.shiftKey&&(document.activeElement===last||!m.contains(document.activeElement))){e.preventDefault();first.focus()}
    }
  }
});
if($('reportAnalyze')) $('reportAnalyze').addEventListener('click',async()=>{
  const sysEl=$('reportSystem'), stEl=$('reportStart'), enEl=$('reportEnd'), status=$('reportStatus');
  const q=(sysEl&&sysEl.value||'').trim().toLowerCase();
  const nameMap=new Map([...sys].map(([id,s])=>[String(s.name||'').toLowerCase(),id]));
  let sid=nameMap.get(q);
  if(sid==null&&q){const hits=[...nameMap.entries()].filter(([n])=>n.startsWith(q)||n.includes(q));
    if(hits.length===1) sid=hits[0][1];}
  if(sid==null){if(status) status.textContent='Система не найдена';return}
  const btn=$('reportAnalyze'); if(btn) btn.disabled=true;
  if(status) status.textContent='Создаю отчёт…';
  const titleEl=$('reportTitleInput'), notesEl=$('reportNotesInput');
  const ev={system_id:sid,kind:'c',title:(titleEl&&titleEl.value||'').trim()||'Battle report',start:reportTimeToUtcIso(stEl&&stEl.value),end:reportTimeToUtcIso(enEl&&enEl.value),notes:(notesEl&&notesEl.value||'').trim()};
  try{
    const r=await fetch('/api/reports',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':(st.me&&st.me.csrf)||''},body:JSON.stringify(ev)});
    const d=await r.json();
    if(d&&d.id){
      const url=new URL(d.url||('/r/'+d.id),location.origin).href;
      if(status) status.textContent='Открываю отчёт…';
      const w=window.open(url,'_blank');
      if(w) w.opener=null;else showToast('Не удалось открыть отчёт — разрешите всплывающие окна');
    }
    else if(status) status.textContent=(d&&d.error)?d.error:'Не удалось создать отчёт';
  }catch(e){if(status) status.textContent='Ошибка создания отчёта'}
  finally{if(btn) btn.disabled=false}
});
if($('settingsClose')) $('settingsClose').addEventListener('click',()=>setSettings(false));
if($('settingsBackdrop')) $('settingsBackdrop').addEventListener('click',()=>setSettings(false));
if($('settingsLang')) $('settingsLang').addEventListener('change',e=>{
  const next=e.target.value==='en'?'en':'ru';
  if(next!==uiLang){uiLang=next;applyLang()}
  syncSettings();
});
if($('settingsClearWatch')) $('settingsClearWatch').addEventListener('click',()=>{
  watchedSystems.clear();saveWatched();syncSettings();
  try{if(typeof panel==='function') panel()}catch(e){}
  showToast('Список отслеживаемых систем очищен');
});
if($('settingsCalm')) $('settingsCalm').addEventListener('click',()=>{
  calm=!calm;try{localStorage.setItem('zames-calm',calm?'1':'0')}catch(e){}
  syncCalm();syncSettings();requestDraw();showToast(calm?'Меньше анимации: включено':'Меньше анимации: выключено');
});
if($('settingsNotify')) $('settingsNotify').addEventListener('click',async()=>{
  if(!('Notification' in window)){showToast('Уведомления недоступны в этом браузере');return}
  try{
    const p=await Notification.requestPermission();
    syncSettings();showToast(p==='granted'?'Уведомления разрешены':'Уведомления не разрешены');
  }catch(e){showToast('Не удалось запросить уведомления')}
});
if($('settingsClearCache')) $('settingsClearCache').addEventListener('click',()=>{
  try{localStorage.removeItem(CACHE_KEY);localStorage.removeItem('zames-map-view')}catch(e){}
  showToast('Локальный кэш очищен');
});
document.addEventListener('keydown',e=>{
  const modal=$('settingsModal');
  if(!modal||modal.hidden) return;
  if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();setSettings(false);return}
  if(e.key==='Tab'){
    const f=[...modal.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')].filter(el=>!el.disabled&&!el.hidden&&el.offsetParent!==null);
    if(f.length){
      e.stopImmediatePropagation();
      const first=f[0],last=f[f.length-1];
      if(e.shiftKey&&(document.activeElement===first||!modal.contains(document.activeElement))){e.preventDefault();last.focus()}
      else if(!e.shiftKey&&(document.activeElement===last||!modal.contains(document.activeElement))){e.preventDefault();first.focus()}
    }
  }
});

const filterPanel=$('filterPanel'),filterToggle=$('filterToggle'),filterScrim=$('filterScrim'),filterClose=$('filterClose'),filterBadge=$('filterBadge'),mapFilter=$('mapFilter');
const TOUR_STEPS=[
  {sel:'#mapbox',title:'Карта',text:'Кольцо — активный бой, пятно — потери за период, линия — путь ганга. Клик по системе или событию открывает карточку и показывает её в ленте.'},
  {sel:'#filterToggle',title:'Фильтры',text:'Фильтры меняют карту и сводку, а лента показывает все видимые события. В режиме червоточин ганги и кемпы скрыты.'},
  {sel:'#mapbox .map-tools',title:'Управление картой',text:'Приближайте карту кнопками или колесом мыши. Перетаскивайте карту, чтобы перемещаться по ней.'},
  {sel:'#legend',title:'Легенда',text:'Легенда объясняет обозначения. Её можно свернуть кнопкой «Скрыть»; в режиме червоточин ганги и кемпы не отображаются.'},
  {sel:'#ticker',title:'Бегущая строка',text:'Здесь собраны события, цены и новости.'},
  {sel:'#list',title:'Лента боёв',text:'«Сейчас» показывает активные события, «История» — завершённые бои. Карточка раскрывается в battle report, кнопки ведут на карту и zKillboard.'},
];
if(wormholeMode) TOUR_STEPS.push({sel:'#whSearchPanel',title:'Поиск системы',text:'Поиск находится в ленте: введите название системы или региона, выберите её и посмотрите, что в ней происходило и когда. Таймлайн обновляется автоматически.'});
TOUR_STEPS.push({sel:'#list .card',title:'Карточки',text:'Клик по стороне или кораблю включает фильтр; повторный клик по тому же элементу снимает его. В карточке есть маршрут, ссылка на zKillboard, battle report и экспорт.'});
let tour=null,tourIdx=0,tourReturnFocus=null,tourRaf=0;
function tourStep(){return TOUR_STEPS[tourIdx]}
function positionTour(){
  if(!tour) return;
  cancelAnimationFrame(tourRaf);
  tourRaf=requestAnimationFrame(()=>{
    const target=tourStep()?document.querySelector(tourStep().sel):null;
    const cw=tour.card.offsetWidth||320,ch=tour.card.offsetHeight||180;
    let left,top;
    if(target){
      const rr=target.getBoundingClientRect(),pad=8;
      tour.hole.hidden=false;
      tour.hole.style.left=(rr.left-pad)+'px';tour.hole.style.top=(rr.top-pad)+'px';
      tour.hole.style.width=(rr.width+pad*2)+'px';tour.hole.style.height=(rr.height+pad*2)+'px';
      if(window.innerWidth>900&&rr.right+16+cw<=window.innerWidth-12){
        left=rr.right+16;top=clamp(rr.top,12,window.innerHeight-ch-12);
      }else if(rr.top>ch+120){
        left=clamp(12,8,window.innerWidth-cw-8);top=rr.top-ch-16;
      }else{
        left=12;top=window.innerHeight-ch-12;
      }
    }else{
      tour.hole.hidden=true;
      left=12;top=12;
    }
    tour.card.style.left=clamp(left,8,Math.max(8,window.innerWidth-cw-8))+'px';
    tour.card.style.top=clamp(top,8,Math.max(8,window.innerHeight-ch-8))+'px';
  });
}
function renderTourStep(){
  if(!tour) return;
  const step=tourStep();
  const en=uiLang==='en';
  $('tourCount').textContent=en?`Step ${tourIdx+1} of ${TOUR_STEPS.length}`:`Шаг ${tourIdx+1} из ${TOUR_STEPS.length}`;
  $('tourTitle').textContent=trEn(step.title);
  $('tourText').textContent=trEn(step.text);
  $('tourPrev').disabled=tourIdx===0;
  $('tourPrev').textContent=en?'Back':'Назад';
  $('tourSkip').textContent=en?'Skip':'Пропустить';
  $('tourClose').setAttribute('aria-label',en?'Close tutorial':'Закрыть обучение');
  $('tourNext').textContent=en?(tourIdx===TOUR_STEPS.length-1?'Done':'Next'):(tourIdx===TOUR_STEPS.length-1?'Готово':'Далее');
  const target=document.querySelector(step.sel);
  if(target) try{target.scrollIntoView({block:'center',behavior:'auto'})}catch(e){}
  positionTour();
}
function moveTour(delta){
  const n=tourIdx+delta;
  if(n<0||n>=TOUR_STEPS.length) return;
  tourIdx=n;renderTourStep();
}
function bindTourButtons(){
  const next=$('tourNext'),prev=$('tourPrev'),skip=$('tourSkip'),close=$('tourClose');
  if(next) next.addEventListener('click',e=>{e.preventDefault();if(tourIdx<TOUR_STEPS.length-1) moveTour(1);else closeTour()});
  if(prev) prev.addEventListener('click',e=>{e.preventDefault();moveTour(-1)});
  if(skip) skip.addEventListener('click',e=>{e.preventDefault();closeTour()});
  if(close) close.addEventListener('click',e=>{e.preventDefault();closeTour()});
}
function startTour(){
  if(tour) return;
  tourReturnFocus=document.activeElement;
  const overlay=document.createElement('div');
  overlay.className='tour-overlay';
  overlay.setAttribute('role','dialog');
  overlay.setAttribute('aria-modal','true');
  overlay.setAttribute('aria-labelledby','tourTitle');
  overlay.innerHTML='<div class="tour-hole" id="tourHole"></div><div class="tour-card" id="tourCard" tabindex="-1"><div class="tour-top"><span id="tourCount"></span><button type="button" class="tour-x" id="tourClose" aria-label="Закрыть обучение">×</button></div><h3 id="tourTitle"></h3><p id="tourText"></p><div class="tour-actions"><button type="button" class="ghost-btn" id="tourSkip">Пропустить</button><span class="tour-spacer"></span><button type="button" class="ghost-btn" id="tourPrev">Назад</button><button type="button" class="ghost-btn tour-next" id="tourNext">Далее</button></div></div>';
  document.body.appendChild(overlay);
  tour={overlay,card:$('tourCard'),hole:$('tourHole')};
  bindTourButtons();
  tourIdx=0;renderTourStep();
  try{tour.card.focus({preventScroll:true})}catch(e){}
}
function closeTour(){
  if(!tour) return;
  const ov=tour.overlay;
  tour=null;
  ov.remove();
  const ret=tourReturnFocus&&tourReturnFocus.isConnected?tourReturnFocus:null;
  tourReturnFocus=null;
  if(ret){try{ret.focus({preventScroll:true})}catch(e){}}
  try{localStorage.setItem('zames-tour-done','1')}catch(e){}
}
if($('helpBox')) $('helpBox').addEventListener('click',e=>{
  if(!e.target.closest('#tourStart')) return;
  e.preventDefault();
  setHelp(false);
  startTour();
});
document.addEventListener('keydown',e=>{
  if(!tour) return;
  if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();closeTour();return}
  if(e.key==='ArrowRight'){e.preventDefault();e.stopImmediatePropagation();if(tourIdx<TOUR_STEPS.length-1){tourIdx++;renderTourStep()}return}
  if(e.key==='ArrowLeft'){e.preventDefault();e.stopImmediatePropagation();if(tourIdx>0){tourIdx--;renderTourStep()}return}
  if(e.key==='Tab'){
    e.stopImmediatePropagation();
    const f=[...tour.card.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')].filter(el=>!el.disabled&&el.offsetParent!==null);
    if(f.length){
      const first=f[0],last=f[f.length-1];
      if(e.shiftKey&&(document.activeElement===first||!tour.card.contains(document.activeElement))){e.preventDefault();last.focus()}
      else if(!e.shiftKey&&(document.activeElement===last||!tour.card.contains(document.activeElement))){e.preventDefault();first.focus()}
    }
  }
});
window.addEventListener('resize',positionTour);
window.addEventListener('scroll',positionTour,{passive:true});
let filterOpen=false,filterReturnFocus=null;
try{filterOpen=localStorage.getItem('zames-filters-open')==='1'}catch(e){}
function setFilterOpen(open,persist,focus){
  const next=!!open,was=filterOpen;
  if(next&&mapPopId!=null) closeMapPop();
  if(next&&!was){
    const ae=document.activeElement;
    if(ae&&ae!==document.body&&!filterPanel.contains(ae)) filterReturnFocus=ae;
  }
  filterOpen=next;
  filterPanel.classList.toggle('is-open',filterOpen);
  filterPanel.setAttribute('aria-hidden',String(!filterOpen));
  filterPanel.toggleAttribute('inert',!filterOpen);
  if(filterScrim) filterScrim.classList.toggle('is-open',filterOpen);
  document.body.classList.toggle('filter-open',filterOpen);
  filterToggle.setAttribute('aria-expanded',String(filterOpen));
  filterToggle.title=filterOpen?'Закрыть фильтры карты':'Открыть фильтры карты';
  if(filterBadge) filterBadge.setAttribute('aria-expanded',String(filterOpen));
  if(mapFilter) mapFilter.setAttribute('aria-expanded',String(filterOpen));
  if(persist!==false){try{localStorage.setItem('zames-filters-open',filterOpen?'1':'0')}catch(e){}}
  syncFilterA11y();
  if(filterOpen){
    renderRegionOptions();requestDraw();
    if(!was&&focus!==false&&filterClose){try{filterClose.focus({preventScroll:true})}catch(e){}}
  }else{
    if(was){
      const ret=filterReturnFocus&&filterReturnFocus.isConnected?filterReturnFocus:filterToggle;
      filterReturnFocus=null;
      try{ret.focus({preventScroll:true})}catch(e){}
    }
  }
}
filterToggle.addEventListener('click',()=>setFilterOpen(!filterOpen));
filterClose.addEventListener('click',()=>setFilterOpen(false));
filterScrim.addEventListener('click',()=>setFilterOpen(false));
if(filterBadge) filterBadge.addEventListener('click',()=>setFilterOpen(true));
if(mapFilter) mapFilter.addEventListener('click',()=>setFilterOpen(!filterOpen));
$('filterDone').addEventListener('click',()=>setFilterOpen(false));
// Тип, секьюрити и сброс точки отсчёта живут в самой панели фильтров, а не в ленте.
filterPanel.addEventListener('click',e=>{
  const kb=e.target.closest('[data-kind]');
  if(kb){kind=kb.dataset.kind;panel();requestDraw();return}
  const sb=e.target.closest('[data-sec]');
  if(sb){
    const v=sb.dataset.sec;
    if(v==='all') secSet.clear();
    else if(secSet.has(v)) secSet.delete(v);
    else secSet.add(v);
    panel();requestDraw();return;
  }
  if(e.target.closest('[data-clear-origin]')) clearFilter();
});
function syncLayerToggles(){
  const d=$('fDark'),c=$('fCamps');
  if(d) d.checked=darkExcluded;
  if(c) c.checked=showCamps;
}
function syncCalm(){
  document.documentElement.classList.toggle('calm',!!calm);
}
function syncFeedSort(){const el=$('feedSort');if(el) el.value=feedSort}
if($('feedSort')) $('feedSort').addEventListener('change',e=>{
  const v=e.target.value;
  if(!['time','isk','pilots'].includes(v)) return;
  feedSort=v;
  try{localStorage.setItem('zames-feed-sort',v)}catch(err){}
  panel();
});
syncFeedSort();
function syncUseMe(){
  const b=$('useMe'),me=st.me||{};if(!b) return;
  const on=!!(me.logged_in&&me.system_id&&sys.has(+me.system_id));
  b.hidden=!on;
  if(on) b.textContent=`Моя система: ${me.system_name||info(me.system_id).name}`;
}
if($('useMe')) $('useMe').addEventListener('click',()=>{
  const me=st.me||{};
  if(!(me.logged_in&&me.system_id&&sys.has(+me.system_id))) return;
  origin=+me.system_id;
  if(radius<=0) radius=5;
  radiusEl.value=String(radius);
  selected=origin;search.value=info(origin).name;
  applyRadius();flyTo(origin);
});
function syncToMap(){
  const b=$('toMap');if(!b) return;
  const mobile=window.matchMedia&&matchMedia('(max-width:760px)').matches;
  b.hidden=!(mobile&&st.loaded);
}
if($('toMap')) $('toMap').addEventListener('click',()=>{
  const box=$('mapbox');
  if(box&&box.scrollIntoView) box.scrollIntoView({block:'start',behavior:reduceMotion()?'auto':'smooth'});
  try{cv.focus({preventScroll:true})}catch(e){}
});
search.addEventListener('input',()=>{sugIdx=0;renderSuggest()});
search.addEventListener('keydown',e=>{
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    if(!sugList.length) return;
    e.preventDefault();sugIdx=(sugIdx+(e.key==='ArrowDown'?1:-1)+sugList.length)%sugList.length;
    suggestEl.querySelectorAll('.sug-item').forEach((el,i)=>{el.classList.toggle('active',i===sugIdx);el.setAttribute('aria-selected',i===sugIdx)});
    syncSuggestAria();
  }else if(e.key==='Enter'){
    if(sugList.length){e.preventDefault();pickSuggestion(sugList[sugIdx])}
  }else if(e.key==='Escape'){
    if(!suggestEl.hidden||sugList.length){e.preventDefault();e.stopPropagation();hideSuggest(true)}
  }
});
suggestEl.addEventListener('click',e=>{const b=e.target.closest('[data-sug]');if(b) pickSuggestion(sugList[+b.dataset.sug])});
radiusEl.addEventListener('input',applyRadius);
$('clearFilter').addEventListener('click',clearFilter);
document.querySelectorAll('[data-feed-mode]').forEach(b=>b.addEventListener('click',()=>{
  const mode=b.dataset.feedMode;if(!['active','history'].includes(mode)||mode===feedMode) return;
  feedMode=mode;expandedKey=null;feedLimit=12;panel();
}));
$('fShip').addEventListener('change',e=>{adv.ship=e.target.value;panel();requestDraw()});
const fCapitalEl=$('fCapital');if(fCapitalEl) fCapitalEl.addEventListener('click',()=>{adv.capital=!adv.capital;syncAdvInputs();panel();requestDraw()});
$('fCamps').addEventListener('change',e=>{showCamps=!!e.target.checked;panel();requestDraw()});
$('presetSave').addEventListener('click',savePreset);
$('presetName').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();savePreset()}});
$('presetList').addEventListener('click',e=>{
  const a=e.target.closest('[data-preset-apply]'),d=e.target.closest('[data-preset-del]');
  if(a){e.stopPropagation();applyPreset(+a.dataset.presetApply)}
  else if(d){e.stopPropagation();deletePreset(+d.dataset.presetDel)}
});
$('fDark').addEventListener('change',e=>{darkExcluded=!!e.target.checked;panel();requestDraw()});
$('fPilots').addEventListener('input',e=>{adv.pilots=parseInt(e.target.value,10)||0;rangeFill(e.target);syncAdvLabels();panel();requestDraw()});
$('fKills').addEventListener('input',e=>{adv.kills=parseInt(e.target.value,10)||0;rangeFill(e.target);syncAdvLabels();panel();requestDraw()});
$('fIsk').addEventListener('input',e=>{const i=parseInt(e.target.value,10)||0;adv.isk=ISK_OPTS[i]||0;rangeFill(e.target);syncAdvLabels();panel();requestDraw()});
$('fPeriod').addEventListener('input',e=>{const i=parseInt(e.target.value,10)||0;adv.heat=HEAT_MIN[i]||30;rangeFill(e.target);syncAdvLabels();panel();requestDraw()});
$('fRegion').addEventListener('change',e=>{adv.region=e.target.value;panel();requestDraw()});
let allyTimer=null;
$('fAlly').addEventListener('input',e=>{
  clearTimeout(allyTimer);
  const v=e.target.value;
  allyTimer=setTimeout(()=>{adv.ally=v;panel();requestDraw()},140);
});
let corpTimer=null;
const fCorpEl=$('fCorp');
if(fCorpEl) fCorpEl.addEventListener('input',e=>{
  clearTimeout(corpTimer);
  const v=e.target.value;
  corpTimer=setTimeout(()=>{adv.corp=v;panel();requestDraw()},140);
});
const statsPeriodEl=$('statsPeriod');
if(statsPeriodEl) statsPeriodEl.addEventListener('change',()=>{
  const v=parseInt(statsPeriodEl.value,10);if(![6,24,168].includes(v)) return;
  statsHours=v;loadStats(true);
});
const statsRegionEl=$('statsRegion');
if(statsRegionEl) statsRegionEl.addEventListener('change',()=>{
  edenStatsRegion=statsRegionEl.value||'';loadStats(true);
});
$('helpBtn').addEventListener('click',e=>{e.preventDefault();e.stopPropagation();setHelp($('helpModal').hidden)});
const helpCloseBtn=$('helpClose');if(helpCloseBtn) helpCloseBtn.addEventListener('click',()=>setHelp(false));
const helpBackdropEl=$('helpBackdrop');if(helpBackdropEl) helpBackdropEl.addEventListener('click',()=>setHelp(false));
const helpModalEl=$('helpModal');if(helpModalEl) helpModalEl.addEventListener('click',e=>{if(e.target===helpModalEl) setHelp(false)});
$('mapState').addEventListener('click',e=>{
  if(e.target.closest('#mapRetry')){clearTimeout(mapTimer);mapTimer=null;loadMap()}
});
document.addEventListener('click',e=>{
  if(!e.target.closest('.search-wrap')&&e.target!==search) hideSuggest();
});
document.addEventListener('keydown',e=>{
  if(!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.defaultPrevented){
    const tag=(e.target&&e.target.tagName)||'';
    const typing=tag==='INPUT'||tag==='TEXTAREA'||tag==='SELECT'||!!(e.target&&e.target.isContentEditable);
    if(!typing&&e.key==='/'){
      e.preventDefault();if(!filterOpen) setFilterOpen(true);
      try{search.focus({preventScroll:true})}catch(err){search.focus()}
      return;
    }
    if(!typing&&(e.key==='f'||e.key==='F'||e.key==='а'||e.key==='А')){
      e.preventDefault();setFilterOpen(!filterOpen);return;
    }
    if(!typing&&(e.key==='t'||e.key==='T'||e.key==='е'||e.key==='Е')){
      e.preventDefault();
      const cur=document.documentElement.dataset.theme||'dark';
      const next=THEMES[(THEMES.indexOf(cur)+1)%THEMES.length];
      applyTheme(next);showToast('Тема: '+(THEME_NAMES[next]||next));return;
    }
  }
  if(e.key==='Tab'&&!$('helpModal').hidden){
    const hm=$('helpModal');
    const f=[...hm.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')].filter(el=>!el.disabled&&!el.hidden&&el.offsetParent!==null);
    if(f.length){
      const first=f[0],last=f[f.length-1];
      if(e.shiftKey&&(document.activeElement===first||!hm.contains(document.activeElement))){e.preventDefault();last.focus()}
      else if(!e.shiftKey&&(document.activeElement===last||!hm.contains(document.activeElement))){e.preventDefault();first.focus()}
    }
    return;
  }
  if(e.key==='Escape'&&!$('helpModal').hidden){e.preventDefault();setHelp(false);return}
  if(e.key==='Tab'&&!$('authBanner').hidden){
    const ab=$('authBanner');
    const f=[...ab.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')].filter(el=>!el.disabled&&!el.hidden&&el.offsetParent!==null);
    if(f.length){
      const first=f[0],last=f[f.length-1];
      if(e.shiftKey&&(document.activeElement===first||!ab.contains(document.activeElement))){e.preventDefault();last.focus()}
      else if(!e.shiftKey&&(document.activeElement===last||!ab.contains(document.activeElement))){e.preventDefault();first.focus()}
    }
    return;
  }
  if(e.key==='Tab'&&filterOpen&&window.matchMedia&&matchMedia('(max-width:760px)').matches){
    const f=[...filterPanel.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')].filter(el=>!el.disabled&&!el.hidden&&el.offsetParent!==null);
    if(f.length){
      const first=f[0],last=f[f.length-1];
      if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}
      else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
      else if(!filterPanel.contains(document.activeElement)){e.preventDefault();first.focus()}
    }
    return;
  }
  if(e.key!=='Escape'||e.defaultPrevented) return;
  if(statusPopEl&&!statusPopEl.hidden){e.preventDefault();feedPillEl.focus();closeStatus();return}
  if(!suggestEl.hidden){e.preventDefault();hideSuggest(true);return}
  if(filterOpen){e.preventDefault();setFilterOpen(false);filterToggle.focus();return}
  if(mapPopId!=null){e.preventDefault();closeMapPop();return}
  if(!tip.hidden||hover!=null){e.preventDefault();hover=null;tip.hidden=true;requestDraw();return}
  if(expandedKey){e.preventDefault();expandedKey=null;panel();requestDraw();return}
  if(selected!=null){e.preventDefault();selected=null;panel();requestDraw();return}
  if(anyFilterActive()){e.preventDefault();clearFilter();return}
});
async function loadMap(){
  if(!(st.me&&st.me.logged_in&&st.me.full_access)) return;
  if(mapBusy) return;
  mapBusy=true;
  try{
    const r=await fetch('/api/map');if(!r.ok) throw new Error('map '+r.status);
    const data=await r.json(),rows=(data.systems||[]).filter(row=>{
  const id=+row[0],region=row.length>5?row[5]:'';
  const wh=row.length>6?+row[6]:(id>=31000000||isWormholeRegion(region));
  return wormholeMode?!!wh:!wh;
});
    if(!rows.length) throw new Error('empty map');
    const nextSys=new Map(),regAgg=new Map();
    if(wormholeMode){
      const groups=new Map();
      for(const row of rows){
        const cls=whClassOf(row[5],row[4]);
        if(!groups.has(cls)) groups.set(cls,[]);
        groups.get(cls).push(row);
      }
      const names=[...groups.keys()].sort(whClassSort);
      const cols=Math.max(1,Math.ceil(Math.sqrt(names.length)));
      const rowsN=Math.ceil(names.length/cols);
      const cellW=1000/cols,cellH=1000/rowsN,inset=.16;
      names.forEach((cls,gi)=>{
        const list=groups.get(cls).slice().sort((a,b)=>String(a[4]).localeCompare(String(b[4])));
        const subCols=Math.max(1,Math.ceil(Math.sqrt(list.length)));
        const subRows=Math.ceil(list.length/subCols);
        const ox=(gi%cols)*cellW,oy=Math.floor(gi/cols)*cellH;
        list.forEach((row,j)=>{
          const fx=inset+(1-2*inset)*((j%subCols)+.5)/subCols;
          const fy=inset+(1-2*inset)*(Math.floor(j/subCols)+.5)/subRows;
          nextSys.set(+row[0],{id:+row[0],x:ox+cellW*fx,y:oy+cellH*fy,sec:row[3],name:row[4],region:cls,cls,wh:true});
        });
        let rg=regAgg.get(cls);
        if(!rg){rg={name:cls,x:0,y:0,n:0,cls};regAgg.set(cls,rg)}
        rg.x+=ox+cellW/2;rg.y+=oy+cellH/2;rg.n++;
      });
      whGrid={cols,rowsN,cellW,cellH,names};
    }else{
      whGrid=null;
      let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
      for(const row of rows){
        const x=row[1],y=-row[2];
        if(x<minX)minX=x;if(x>maxX)maxX=x;if(y<minY)minY=y;if(y>maxY)maxY=y;
      }
      const span=Math.max(maxX-minX,maxY-minY)||1;
      for(const [id,x,y,sc,name,region,wh] of rows){
        const s={id,x:(x-minX)/span*1000,y:(-y-minY)/span*1000,sec:sc,name,region,wh:!!wh};
        nextSys.set(id,s);
        if(region){
          let rg=regAgg.get(region);
          if(!rg){rg={name:region,x:0,y:0,n:0};regAgg.set(region,rg)}
          rg.x+=s.x;rg.y+=s.y;rg.n++;
        }
      }
    }
    const flat=[],am=new Map();
    for(const [a,b] of data.gates||[]){
      const sa=nextSys.get(a),sb=nextSys.get(b);if(!sa||!sb) continue;
      if(wormholeMode&&(!isWhSystem(sa.id)||!isWhSystem(sb.id))) continue;
      flat.push(sa.x,sa.y,sb.x,sb.y);
      if(!am.has(a))am.set(a,[]);am.get(a).push(b);
      if(!am.has(b))am.set(b,[]);am.get(b).push(a);
    }
    sys=nextSys;gatePts=new Float32Array(flat);adj=am;pathCache.clear();
    let bMinX=Infinity,bMaxX=-Infinity,bMinY=Infinity,bMaxY=-Infinity;
    for(const s of nextSys.values()){if(s.x<bMinX)bMinX=s.x;if(s.x>bMaxX)bMaxX=s.x;if(s.y<bMinY)bMinY=s.y;if(s.y>bMaxY)bMaxY=s.y}
    mapBounds={minX:Number.isFinite(bMinX)?bMinX:0,maxX:Number.isFinite(bMaxX)?bMaxX:1000,minY:Number.isFinite(bMinY)?bMinY:0,maxY:Number.isFinite(bMaxY)?bMaxY:1000};
    regions=[...regAgg.values()].sort((a,b)=>b.n-a.n).map(r=>({name:r.name,x:r.x/r.n,y:r.y/r.n}));
    renderRegionOptions();
    $('mapState').hidden=true;$('mapState').innerHTML='';
    search.disabled=false;
    if(whSearchEl) whSearchEl.disabled=false;
    syncWhTimeline();
    mapError=false;mapRetryAt=0;clearTimeout(mapTimer);mapTimer=null;
    fitted=true;fitView();
    if(!urlRestored){urlRestored=true;applyUrlState()}
    updateLegend();syncUseMe();requestDraw();panel();
    if(pendingFly!=null&&sys.has(pendingFly)){const id=pendingFly;pendingFly=null;flyTo(id)}
    if(origin){updateOriginChip();panel()}
  }catch(e){
    mapError=true;mapRetryAt=Date.now()+MAP_RETRY_MS;
    $('mapState').hidden=false;
    $('mapState').innerHTML='<span>Карта не загрузилась — повтор через <b id="mapRetryIn">5</b> с.</span><button type="button" class="retry-btn" id="mapRetry">Повторить</button>';
    clearTimeout(mapTimer);
    mapTimer=setTimeout(loadMap,MAP_RETRY_MS);
  }finally{
    mapBusy=false;updateTimers();
  }
}

const THEMES=['light','dark','deep'];
const THEME_ICONS={
  light:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/>',
  dark:'<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  deep:'<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 0 0 16z" fill="currentColor" stroke="none"/>'
};
function syncThemeBtn(t){
  const b=$('themeBtn');if(!b) return;
  const svg=b.querySelector('svg');
  if(svg) svg.innerHTML=THEME_ICONS[t]||THEME_ICONS.dark;
  const label=uiLang==='en'?`Theme: ${({light:'light',dark:'dark',deep:'very dark'}[t]||t)} · click to change`:`Тема: ${THEME_NAMES[t]||t} · нажмите, чтобы сменить`;
  b.title=label;b.setAttribute('aria-label',label);
}
function applyTheme(t){
  if(!THEMES.includes(t)) t='dark';
  document.documentElement.dataset.theme=t;
  try{localStorage.setItem('zames-theme',t)}catch(e){}
  syncThemeBtn(t);syncSettings();
  if(!reduceMotion()){
    const root=document.documentElement;
    root.classList.add('theme-fade');
    clearTimeout(themeFadeT);
    themeFadeT=setTimeout(()=>root.classList.remove('theme-fade'),320);
  }
  const meta=document.querySelector('meta[name=theme-color]');
  if(meta) meta.content=getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  readPalette();requestDraw();
}
if($('themeBtn')) $('themeBtn').addEventListener('click',()=>{
  const cur=document.documentElement.dataset.theme||'dark';
  const i=THEMES.indexOf(cur);
  applyTheme(THEMES[(i+1)%THEMES.length]);
});
document.addEventListener('click',async e=>{
  const b=e.target.closest('#logoutBtn');if(!b) return;
  e.preventDefault();
  try{await fetch('/auth/logout',{method:'POST',headers:{'X-CSRF-Token':(st.me&&st.me.csrf)||''}})}catch(err){}
  location.href='/';
});
document.addEventListener('click',e=>{
  const b=e.target.closest('#statsUnlock');if(!b) return;
  e.preventDefault();
  const banner=$('authBanner'),p=$('authPassword');
  if(banner) banner.hidden=false;
  if(p) p.focus();
  showToast('Введите пароль DarkSide для полного доступа');
});

function heatFor(id){
  id=+id||0;
  return (heatList()||[]).find(h=>+h[0]===id)||null;
}
function mapPopContent(id){
  id=+id||0;
  let ev=mapCardFor(id);
  if(ev&&darkExcluded&&ev.dark) ev=null;
  const heat=heatFor(id),s=info(id);
  if(!ev&&!heat) return '';
  const kind=ev?eventKind(ev):'f';
  let body='';
  if(ev){
    const sm=eventSummary(ev,kind==='g');
    body+=`<div class="map-pop-summary">${fcRow(ev,kind)}<div class="card-meta">${sm.meta}</div><div class="card-sub">${sm.sub}</div><div class="card-facts">${sm.facts}</div></div>`;
    body+=`<div class="map-pop-detail">${detailHtml(ev,kind,{popup:true})}</div>`;
  }else{
    body+=`<p class="map-pop-note">Активного боя, ганга или кемпа здесь сейчас нет. Потерь за ${periodShort(adv.heat)}: <b>${heat[1]}</b>, последняя — ${heat[2]} мин назад.</p>`;
  }
  if(ev&&heat) body+=`<p class="map-pop-note">Потерь за ${periodShort(adv.heat)}: <b>${heat[1]}</b>.</p>`;
  const rt=battleRoute(id);
  const routeBtn=rt&&rt.jumps>0?`<a class="map-pop-btn" href="${esc(dotlanRouteUrl(rt.from,rt.to))}" target="_blank" rel="noopener noreferrer">Маршрут · ${rt.jumps} ${plural(rt.jumps,'прыжок','прыжка','прыжков')} ↗</a>`:'';
  const dotlanSys=`<a class="map-pop-btn" href="https://evemaps.dotlan.net/system/${encodeURIComponent(s.name||String(id))}" target="_blank" rel="noopener noreferrer">Dotlan ↗</a>`;
  const actions=ev
    ?`<div class="map-pop-actions"><button type="button" class="map-pop-btn primary" data-pop-feed="${id}">Показать в ленте</button>${routeBtn}</div>`
    :`<div class="map-pop-actions"><a class="map-pop-btn" href="${zkUrl(id)}" target="_blank" rel="noopener noreferrer">zKillboard ↗</a>${dotlanSys}<button type="button" class="map-pop-btn" data-share-system="${id}">Поделиться</button>${routeBtn}</div>`;
  const kills=killsBlockHtml(id);
  const head=ev?cardHeadHtml(ev,id,kind,{popup:true}):`<div class="card-head map-pop-head"><span class="sec ${secClass(s.sec)}">${secText(s.sec)}</span><b class="card-name">${esc(s.name)}</b><span class="card-region">${esc(s.region||'')}</span><button type="button" class="map-pop-close" data-pop-close aria-label="Закрыть карточку" title="Закрыть"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg></button></div>`;
  return `${head}${body}${actions}${kills}`;
}
function renderMapPopPos(){
  if(mapPop.hidden||!mapPopAt) return;
  if(window.matchMedia&&matchMedia('(max-width:760px)').matches){
    mapPop.style.left='';mapPop.style.top='';return;
  }
  const box=$('mapbox'),w=box.clientWidth,h=box.clientHeight,pw=mapPop.offsetWidth,ph=mapPop.offsetHeight;
  let left=mapPopAt.x+12,top=mapPopAt.y+12;
  if(left+pw>w-8) left=mapPopAt.x-pw-12;
  if(top+ph>h-8) top=mapPopAt.y-ph-12;
  mapPop.style.left=clamp(left,8,Math.max(8,w-pw-8))+'px';
  mapPop.style.top=clamp(top,8,Math.max(8,h-ph-8))+'px';
}
function openMapPop(id,x,y){
  const html=mapPopContent(id);if(!html){closeMapPop();return}
  if(mapPop.hidden||mapPopId==null) popFocusReturn=document.activeElement;
  mapPopId=+id;
  if(Number.isFinite(x)&&Number.isFinite(y)) mapPopAt={x,y};
  mapPop.innerHTML=html;mapPop.hidden=false;applySparks(mapPop);
  hydrateKills(mapPop);
  renderMapPopPos();
  try{mapPop.focus({preventScroll:true})}catch(e){}
}
function renderMapPop(){
  if(mapPopId==null||mapPop.hidden) return;
  const html=mapPopContent(mapPopId);
  if(!html){closeMapPop();return}
  const top=mapPop.scrollTop;
  mapPop.innerHTML=html;applySparks(mapPop);hydrateKills(mapPop);renderMapPopPos();mapPop.scrollTop=top;
}
function closeMapPop(){
  const had=!mapPop.hidden;
  mapPop.hidden=true;mapPop.innerHTML='';mapPopId=null;mapPopAt=null;
  if(had){
    const ret=popFocusReturn&&popFocusReturn.isConnected?popFocusReturn:cv;
    popFocusReturn=null;
    try{ret.focus({preventScroll:true})}catch(e){}
  }
}
function applyQuickFilter(type,value){
  value=value==null?'':String(value);
  if(type==='cap'){adv.capital=true;showToast('Фильтр: только события с капиталами')}
else if(type==='ally'&&value&&value!=='Без альянса'){
  if(adv.ally===value) adv.ally=''; else adv.ally=value;
  showToast(adv.ally?`Фильтр по альянсу «${value}»`:`Фильтр по альянсу снят`);
}
else if(type==='ship'&&value){
  if(adv.ship===value) adv.ship=''; else adv.ship=value;
  showToast(adv.ship?`Фильтр по кораблю «${value}»`:`Фильтр по кораблю снят`);
}
  else if(type==='region'&&value){adv.region=value;showToast(`Фильтр по региону «${value}»`)}
  else return;
  syncAdvInputs();panel();requestDraw();
  if(mapPopId!=null) renderMapPop();
}
function showEventOnMap(id){
  id=+id||0;if(!id||!sys.has(id)) return;
  selected=id;markFlash(id);
  flyTo(id);
  openMapPop(id,cv.clientWidth/2,cv.clientHeight/2);
  if(window.matchMedia&&matchMedia('(max-width:760px)').matches){
    const box=$('mapbox');if(box&&box.scrollIntoView) try{box.scrollIntoView({block:'start',behavior:reduceMotion()?'auto':'smooth'})}catch(e){}
  }
  showToast(`Система ${info(id).name} на карте`);
}
function scrollCardIntoView(card,block){
  const list=$('list');if(!card||!list) return;
  const centered=block==='center';
  const mobile=window.matchMedia&&matchMedia('(max-width:760px)').matches;
  if(mapIsFull()||(!mobile&&centered)){
    const lr=list.getBoundingClientRect(),cr=card.getBoundingClientRect();
    let dy=0;
    if(centered||cr.top<lr.top||cr.bottom>lr.bottom) dy=cr.top-lr.top-(lr.height-cr.height)/2;
    if(!dy) return;
    const target=list.scrollTop+dy;
    const calm=document.documentElement.classList.contains('calm')||(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches);
    if(calm||mapIsFull()){list.scrollTop=target;return}
    try{list.scrollTo({top:target,behavior:'smooth'})}catch(e){list.scrollTop=target}
    return;
  }
  try{card.scrollIntoView({block:block||'nearest',inline:'nearest'})}catch(e){try{card.scrollIntoView()}catch(err){}}
}
function toggleCard(el){
  const id=+el.dataset.id,key=el.dataset.key,willOpen=!el.classList.contains('is-open');
  document.querySelectorAll('#list .card.is-open').forEach(c=>{
    if(c!==el){c.classList.remove('is-open');c.setAttribute('aria-expanded','false')}
  });
  el.classList.toggle('is-open',willOpen);
  el.setAttribute('aria-expanded',String(willOpen));
  expandedKey=willOpen?key:null;
  selected=id;
  document.querySelectorAll('#list .card').forEach(c=>{
    const on=c===el;
    c.classList.toggle('is-selected',on);
    c.setAttribute('aria-pressed',String(on));
  });
  if(willOpen){scrollCardIntoView(el,'nearest');hydrateKills(el)}
  flyTo(id);requestDraw();
}
function mapCardFor(id){
  id=+id||0;
  const fights=st.active||[],gangs=st.gangs||[],camps=st.camps||[];
  if(wormholeMode) return fights.find(f=>+f.system_id===id&&eventOk(f))||null;
  if(kind==='gang') return gangs.find(q=>+q.system_id===id)||null;
  if(kind==='fight') return fights.find(f=>+f.system_id===id)||null;
  return fights.find(f=>+f.system_id===id)||gangs.find(q=>+q.system_id===id)||(showCamps?camps.find(c=>+c.system_id===id):null)||null;
}
function cardForSelection(id){
  id=+id||0;
  const ev=mapCardFor(id);
  if(ev){
    const ek=eventKind(ev),key=(ek==='g'?'g':ek==='c'?'c':'f')+id;
    const c=document.querySelector(`#list .card[data-key="${key}"]`);
    if(c) return c;
  }
  return document.querySelector(`#list .card[data-id="${id}"]`);
}
function selectCard(id,more,block){
  id=+id||0;
  selected=id;
  markFlash(id);
  const card=cardForSelection(id);
  document.querySelectorAll('#list .card').forEach(c=>{
    const on=c===card;
    c.classList.toggle('is-selected',on);
    c.setAttribute('aria-pressed',String(on));
  });
  if(card&&more===false){
    card.classList.remove('is-open');card.setAttribute('aria-expanded','false');
    if(expandedKey===card.dataset.key) expandedKey=null;
  }
  if(card&&more!==false){
    document.querySelectorAll('#list .card.is-open').forEach(c=>{
      if(c!==card){c.classList.remove('is-open');c.setAttribute('aria-expanded','false')}
    });
    card.classList.add('is-open');card.setAttribute('aria-expanded','true');expandedKey=card.dataset.key;
    scrollCardIntoView(card,block||'nearest');
    hydrateKills(card);
  }
}
function hasFeedEvent(list,id){
  return (list||[]).some(o=>+o.system_id===id&&(!darkExcluded||!o.dark)&&inFeed(o));
}
function focusFeedSystem(id,open,block){
  id=+id||0;if(!id) return false;
  const activeHas=hasFeedEvent(st.active,id)||hasFeedEvent(st.gangs,id)||(showCamps&&hasFeedEvent(st.camps,id));
  const historyHas=hasFeedEvent(st.ended,id);
  let card=cardForSelection(id);
  if(activeHas&&feedMode!=='active'){
    feedMode='active';expandedKey=null;panel();card=cardForSelection(id);
  }else if(!activeHas&&historyHas&&feedMode!=='history'){
    feedMode='history';expandedKey=null;panel();card=cardForSelection(id);
  }
  if(!card&&historyHas&&feedMode!=='history'){
    feedMode='history';expandedKey=null;panel();card=cardForSelection(id);
  }
  if(!card&&activeHas&&feedMode!=='active'){
    feedMode='active';expandedKey=null;panel();card=cardForSelection(id);
  }
  if(!card) return false;
  selectCard(id,open!==false,block||'nearest');
  return true;
}
document.addEventListener('error',e=>{
  const img=e.target;
  if(!img||img.tagName!=='IMG'||!img.classList.contains('ship-ico')) return;
  const ph=document.createElement('span');ph.className='ship-noimg';ph.textContent='?';
  img.replaceWith(ph);
},true);
mapPop.addEventListener('click',e=>{
  const cp=e.target.closest('[data-cap-filter]');if(cp){e.preventDefault();e.stopPropagation();applyQuickFilter('cap');return}
  const fa=e.target.closest('[data-filter-ally]');if(fa){e.preventDefault();e.stopPropagation();applyQuickFilter('ally',fa.dataset.filterAlly);return}
  const fs=e.target.closest('[data-filter-ship]');if(fs){e.preventDefault();e.stopPropagation();applyQuickFilter('ship',fs.dataset.filterShip);return}
  const fm=e.target.closest('[data-focus-map]');if(fm){e.stopPropagation();showEventOnMap(+fm.dataset.focusMap);return}
  const wm=e.target.closest('[data-watch-system]');if(wm){e.stopPropagation();toggleWatchSystem(+wm.dataset.watchSystem);return}
  const br=e.target.closest('[data-br-open]');if(br){e.stopPropagation();openBattleReportTab(+br.dataset.brOpen,br.dataset.brKind);return}
  const sh=e.target.closest('[data-share-system]');if(sh){e.stopPropagation();shareSystem(sh.dataset.shareSystem);return}
  const ex=e.target.closest('[data-export]');if(ex){e.stopPropagation();exportEvent(+ex.dataset.exportId,ex.dataset.exportKind,ex.dataset.export);return}
  const mr=e.target.closest('[data-map-route]');if(mr){e.stopPropagation();toggleMapRoute(+mr.dataset.mapRoute);return}
  if(e.target.closest('.card-menu')){e.stopPropagation();return}
  const b=e.target.closest('button');if(!b) return;
  if(b.dataset.brTab){e.stopPropagation();setReportTab(b.dataset.brTab,true,'mapPop');return}
  if(b.hasAttribute('data-pop-close')){closeMapPop();return}
  if(b.dataset.popFeed!=null){
    const id=+b.dataset.popFeed;
    closeMapPop();setFilterOpen(false);
    if(!focusFeedSystem(id,true,'center')){selected=id;panel();requestDraw()}
    requestDraw();
  }
});
const brStageEl=$('brStage');
if(brStageEl) brStageEl.addEventListener('click',e=>{
  const ex=e.target.closest('[data-export]');if(ex){e.preventDefault();exportEvent(+ex.dataset.exportId,ex.dataset.exportKind,ex.dataset.export);return}
});
document.querySelector('aside').addEventListener('click',e=>{
  if(e.target.closest('a')) return;
  const cp=e.target.closest('[data-cap-filter]');if(cp){e.preventDefault();e.stopPropagation();applyQuickFilter('cap');return}
  const fa=e.target.closest('[data-filter-ally]');if(fa){e.preventDefault();e.stopPropagation();applyQuickFilter('ally',fa.dataset.filterAlly);return}
  const fs=e.target.closest('[data-filter-ship]');if(fs){e.preventDefault();e.stopPropagation();applyQuickFilter('ship',fs.dataset.filterShip);return}
  const fm=e.target.closest('[data-focus-map]');if(fm){e.stopPropagation();showEventOnMap(+fm.dataset.focusMap);return}
  const wm=e.target.closest('[data-watch-system]');if(wm){e.stopPropagation();toggleWatchSystem(+wm.dataset.watchSystem);return}
  const br=e.target.closest('[data-br-open]');if(br){e.stopPropagation();openBattleReportTab(+br.dataset.brOpen,br.dataset.brKind);return}
  const sh=e.target.closest('[data-share-system]');if(sh){e.stopPropagation();shareSystem(sh.dataset.shareSystem);return}
  const ex=e.target.closest('[data-export]');if(ex){e.stopPropagation();exportEvent(+ex.dataset.exportId,ex.dataset.exportKind,ex.dataset.export);return}
  const mr=e.target.closest('[data-map-route]');if(mr){e.stopPropagation();toggleMapRoute(+mr.dataset.mapRoute);return}
  const brTab=e.target.closest('[data-br-tab]');
  if(brTab){e.stopPropagation();setReportTab(brTab.dataset.brTab,true,'list');return}
  if(e.target.closest('.card-menu')){e.stopPropagation();return}
  const card=e.target.closest('.card');
  if(card){toggleCard(card);return}
  const b=e.target.closest('button');if(!b) return;
  if(b.id==='feedRetry'){clearTimeout(loadTimer);loadTimer=null;load();return}
  if(b.id==='feedMore'){feedLimit+=12;panel();return}
  if(b.id==='newEvents'){newEventsCount=0;$('list').scrollTop=0;panel();load();return}
});
document.querySelector('aside').addEventListener('keydown',e=>{
  if(e.key!=='Enter'&&e.key!==' ') return;
  const card=e.target.closest('.card');
  if(!card||e.target!==card) return;
  e.preventDefault();toggleCard(card);
});
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-pilot]');
  if(b&&!b.disabled){const id=+b.dataset.pilot;if(id) flyTo(id)}
});

$('zoomIn').addEventListener('click',()=>{anim=null;zoomAt(1.35,cv.clientWidth/2,cv.clientHeight/2)});
$('zoomOut').addEventListener('click',()=>{anim=null;zoomAt(1/1.35,cv.clientWidth/2,cv.clientHeight/2)});
const mapBoxEl=$('mapbox'),mapFullBtn=$('mapFull');
let filterHome=null;
function fsElement(){return document.fullscreenElement||document.webkitFullscreenElement||null}
function mapIsFull(){return !!mapBoxEl&&fsElement()===mapBoxEl}
function mountFilterForFullscreen(on){
  const panel=$('filterPanel'),scrim=$('filterScrim');
  if(!mapBoxEl||!panel||!scrim) return;
  if(on&&!mapBoxEl.contains(panel)){
    filterHome={parent:panel.parentNode,next:panel.nextSibling};
    mapBoxEl.append(scrim,panel);
  }else if(!on&&filterHome&&mapBoxEl.contains(panel)){
    const parent=filterHome.parent,next=filterHome.next&&filterHome.next.parentNode===parent?filterHome.next:null;
    parent.insertBefore(scrim,next);
    parent.insertBefore(panel,next);
    filterHome=null;
  }
}
function syncMapFull(){
  const on=mapIsFull();
  if(mapFullBtn){
    mapFullBtn.setAttribute('aria-pressed',String(on));
    mapFullBtn.title=on?'Выйти из полноэкранного режима':'Карта на весь экран';
    mapFullBtn.setAttribute('aria-label',mapFullBtn.title);
  }
  mountFilterForFullscreen(on);
  if(mapBoxEl) mapBoxEl.classList.toggle('is-fullscreen',on);
  onResize();
}
async function toggleMapFull(){
  if(!mapBoxEl) return;
  try{
    if(mapIsFull()){
      if(document.exitFullscreen) await document.exitFullscreen();
      else if(document.webkitExitFullscreen) document.webkitExitFullscreen();
    }else if(mapBoxEl.requestFullscreen){
      await mapBoxEl.requestFullscreen();
    }else if(mapBoxEl.webkitRequestFullscreen){
      mapBoxEl.webkitRequestFullscreen();
    }else{
      showToast('Полный экран недоступен в этом браузере');return;
    }
  }catch(e){showToast('Не удалось перейти в полный экран')}
  syncMapFull();
}
if(mapFullBtn){
  mapFullBtn.addEventListener('click',toggleMapFull);
  document.addEventListener('fullscreenchange',syncMapFull);
  document.addEventListener('webkitfullscreenchange',syncMapFull);
}
const saveViewBtn=$('saveView'),restoreViewBtn=$('restoreView');
const langToggleBtn=$('langToggle');
if(langToggleBtn) langToggleBtn.addEventListener('click',toggleLang);
applyLang();
if(saveViewBtn) saveViewBtn.addEventListener('click',saveMapView);
if(restoreViewBtn) restoreViewBtn.addEventListener('click',restoreMapView);
function syncMapToggles(){
  for(const [id,on] of [['heatToggle',showHeat],['labelsToggle',showLabels],['minimapToggle',showMinimap]]){
    const b=$(id);if(b) b.setAttribute('aria-pressed',String(!!on));
  }
  const mini=$('minimap');if(mini) mini.hidden=!showMinimap;
}
if($('heatToggle')) $('heatToggle').addEventListener('click',()=>{showHeat=!showHeat;try{localStorage.setItem('zames-heat',showHeat?'1':'0')}catch(e){}syncMapToggles();requestDraw();showToast(showHeat?'Тепловая карта включена':'Тепловая карта скрыта')});
if($('labelsToggle')) $('labelsToggle').addEventListener('click',()=>{showLabels=!showLabels;try{localStorage.setItem('zames-labels',showLabels?'1':'0')}catch(e){}syncMapToggles();requestDraw();showToast(showLabels?'Подписи систем включены':'Подписи систем скрыты')});
if($('minimapToggle')) $('minimapToggle').addEventListener('click',()=>{showMinimap=!showMinimap;try{localStorage.setItem('zames-minimap',showMinimap?'1':'0')}catch(e){}syncMapToggles();requestDraw()});
(function(){
  const mini=$('minimap');if(!mini) return;
  let dragId=null,downAtMini=null;
  const worldAt=e=>{
    const r=mini.getBoundingClientRect(),mx=(e.clientX-r.left)/r.width,my=(e.clientY-r.top)/r.height;
    const b=mapBounds,spanX=b.maxX-b.minX||1,spanY=b.maxY-b.minY||1;
    return [b.minX+clamp(mx,0,1)*spanX,b.minY+clamp(my,0,1)*spanY];
  };
  const panTo=e=>{
    if(!sys.size) return;
    const [wx,wy]=worldAt(e),w=cv.clientWidth,h=cv.clientHeight;
    anim=null;view.x=w/2-wx*view.k;view.y=h/2-wy*view.k;requestDraw();
  };
  mini.addEventListener('pointerdown',e=>{
    if(!sys.size||(e.pointerType==='mouse'&&e.button!==0)) return;
    dragId=e.pointerId;downAtMini={x:e.clientX,y:e.clientY};
    try{mini.setPointerCapture(dragId)}catch(err){}
    panTo(e);e.preventDefault();
  });
  mini.addEventListener('pointermove',e=>{
    if(dragId!==e.pointerId) return;
    panTo(e);
  });
  const end=e=>{
    if(dragId!==e.pointerId) return;
    try{mini.releasePointerCapture(dragId)}catch(err){}
    dragId=null;downAtMini=null;
  };
  mini.addEventListener('pointerup',end);
  mini.addEventListener('pointercancel',end);
})();
const feedListEl=$('list');
if(feedListEl) feedListEl.addEventListener('scroll',()=>{
  if(newEventsCount>0&&feedListEl.scrollTop<=4){newEventsCount=0;const nb=$('newEvents');if(nb) nb.hidden=true;}
},{passive:true});
syncMapToggles();

const pts=new Map();
let dragMoved=false,downAt=null,lastW=0,lastH=0;
function local(e){const r=cv.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top]}
function showTip(x,y){
  if(hoverGang&&mapPopId==null){
    const q=hoverGang;
    const ids=(q.trail||[]).map(x=>+x).filter(id=>Number.isFinite(id)&&id>0);
    const names=ids.map(id=>info(id).name||String(id));
    const route=names.length<=8?names.join(' → '):names.slice(0,8).join(' → ')+' → …';
    const jumps=Math.max(0,gangPath(q.trail).length-1);
    const al=rawAllies(q.alliances)||'Без альянса';
    const fleet=topShipText((q.ships||{}).used,5);
    const lines=[`Ганг · ${al}`];
    if(route) lines.push(`Маршрут${jumps>1?` (${jumps} ${plural(jumps,'прыжок','прыжка','прыжков')})`:''}: ${route}`);
    if(fleet) lines.push(`Состав: ${fleet}`);
    lines.push(`Пилоты: ${q.pilots} ${plural(q.pilots,'пилот','пилота','пилотов')} · киллы: ${q.kills} · ${isk(q.isk)} ISK`);
    const text=lines.join('\n');
    if(tip.textContent!==text) tip.textContent=text;
    tip.hidden=false;
    const w=cv.clientWidth,h2=cv.clientHeight,tw=tip.offsetWidth,th=tip.offsetHeight;
    tip.style.left=clamp(x+14,4,Math.max(4,w-tw-4))+'px';
    tip.style.top=clamp(y+14,4,Math.max(4,h2-th-4))+'px';
    return;
  }
  if(hoverCluster!=null&&hover==null&&mapPopId==null){
    const cc=hoverCluster,text=`Скопление событий: ${cc.n} · систем: ${cc.ids.length}\nКлик — приблизить`;
    if(tip.textContent!==text) tip.textContent=text;
    tip.hidden=false;
    const w=cv.clientWidth,h2=cv.clientHeight,tw=tip.offsetWidth,th=tip.offsetHeight;
    tip.style.left=clamp(x+14,4,Math.max(4,w-tw-4))+'px';
    tip.style.top=clamp(y+14,4,Math.max(4,h2-th-4))+'px';
    return;
  }
  if(hover==null||mapPopId!=null){tip.hidden=true;return}
  const s=info(hover),h=heatList().find(hh=>+hh[0]===hover);
  const lines=[`${s.name}  ${secText(s.sec)}`,`${s.region||'—'}`];
  const jd=jumpsText(hover);
  if(jd!=null) lines.push(jd===0?'Вы в этой системе':`От вас: ${jd} ${plural(jd,'прыжок','прыжка','прыжков')} по вратам`);
  lines.push(`Потерь за ${periodShort(adv.heat)}: ${h?h[1]:0}`);
  if(kind!=='gang'){
    const f=(st.active||[]).find(f=>+f.system_id===hover);
    if(f){
      lines.push(`Бой: ${f.pilots} ${plural(f.pilots,'пилот','пилота','пилотов')} · ${f.kills} ${plural(f.kills,'потеря','потери','потерь')} · ${isk(f.isk)} ISK`);
      const recent5=lastBarsSum(f.bars,5);
      lines.push(`Идёт ${durText(f.minutes)} · за 5 мин: ${recent5} ${plural(recent5,'потеря','потери','потерь')}`);
      const top=topShipText((f.ships||{}).lost,2);if(top) lines.push(`Топ потерь: ${top}`);
      const a=rawAllies(f.alliances);if(a) lines.push(`Альянсы: ${a}`);
    }
  }
  if(kind!=='fight'){
    const q=(st.gangs||[]).find(q=>+q.system_id===hover);
    if(q){
      lines.push(`Ганг: ${q.pilots} ${plural(q.pilots,'пилот','пилота','пилотов')} · ${q.kills} ${plural(q.kills,'килл','килла','киллов')} · ${isk(q.isk)} ISK`);
      const route=routeText(q.trail),jumps=Math.max(0,gangPath(q.trail).length-1);
      if(route) lines.push(jumps>1?`Маршрут (${jumps} ${plural(jumps,'прыжок','прыжка','прыжков')} по вратам): ${route}`:`Маршрут: ${route}`);
      const top=topShipText((q.ships||{}).lost,2);if(top) lines.push(`Топ потерь: ${top}`);
      const a=rawAllies(q.alliances);if(a) lines.push(`Альянсы: ${a}`);
    }
  }
  if(kind==='all'&&showCamps){
    const c=(st.camps||[]).find(c=>+c.system_id===hover);
    if(c){
      lines.push(`Кемп: ${c.pilots} ${plural(c.pilots,'пилот','пилота','пилотов')} · ${c.kills} ${plural(c.kills,'килл','килла','киллов')} · ${isk(c.isk)} ISK · ${c.ago<=0?'только что':c.ago+' мин назад'}`);
      const top=topShipText((c.ships||{}).used,3);if(top) lines.push(`Флот: ${top}`);
      const a=rawAllies(c.alliances);if(a) lines.push(`Альянсы: ${a}`);
      if(c.minutes>0) lines.push(`Удержание: ${durText(c.minutes)}`);
    }
  }
  const text=lines.join('\n');
  if(tip.textContent!==text) tip.textContent=text;
  tip.hidden=false;
  const w=cv.clientWidth,h2=cv.clientHeight,tw=tip.offsetWidth,th=tip.offsetHeight;
  tip.style.left=clamp(x+14,4,Math.max(4,w-tw-4))+'px';
  tip.style.top=clamp(y+14,4,Math.max(4,h2-th-4))+'px';
}
function nearestAt(x,y,maxPx){
  if(!sys.size) return null;
  const k=view.k,wx=(x-view.x)/k,wy=(y-view.y)/k,thr=maxPx/k;
  let best=null,bd=thr*thr;
  for(const s of sys.values()){
    if(wormholeMode && !s.wh) continue;
    const dx=s.x-wx,dy=s.y-wy,d=dx*dx+dy*dy;
    if(d<=bd){bd=d;best=s.id}
  }
  return best;
}
function pointSegDist(px,py,x1,y1,x2,y2){
  const dx=x2-x1,dy=y2-y1,l2=dx*dx+dy*dy;
  let t=l2?((px-x1)*dx+(py-y1)*dy)/l2:0;
  t=clamp(t,0,1);
  return Math.hypot(px-(x1+t*dx),py-(y1+t*dy));
}
function eventHitAt(x,y){
  if(!sys.size) return null;
  const k=view.k,x0=view.x,y0=view.y;
  let best=null,bestScore=Infinity;
  const consider=(id,score)=>{if(score<bestScore){bestScore=score;best=+id}};
  if(kind==='all'){
    for(const c of st.camps||[]){
      if(!eventOk(c)) continue;
      const s=sys.get(+c.system_id);if(!s) continue;
      const sx=s.x*k+x0,sy=s.y*k+y0,d=Math.hypot(x-sx,y-sy),rr=15;
      if(d<=rr) consider(c.system_id,.7+d/rr);
    }
  }
  if(kind!=='gang'){
    for(const f of st.active||[]){
      if(!eventOk(f)) continue;
      const s=sys.get(+f.system_id);if(!s) continue;
      const sx=s.x*k+x0,sy=s.y*k+y0,d=Math.hypot(x-sx,y-sy),rr=13+Math.sqrt(Math.max(0,+f.kills||0))*2.2+6;
      if(d<=rr) consider(f.system_id,d/rr);
    }
    const heatScale=clamp(Math.sqrt(k),.85,1.8);
    for(const h of heatList()||[]){
      const id=+h[0];if(!ok(id)) continue;
      const s=sys.get(id);if(!s) continue;
      const sx=s.x*k+x0,sy=s.y*k+y0,d=Math.hypot(x-sx,y-sy);
      const rr=(11+Math.sqrt(Math.max(0,+h[1]||0))*8)*heatScale+5;
      if(d<=rr) consider(id,2+d/rr);
    }
  }
  if(kind!=='fight'){
    for(const q of st.gangs||[]){
      if(!eventOk(q)) continue;
      const pts=[];
      for(const id of gangPath(q.trail)){const s=sys.get(+id);if(s)pts.push([s.x*k+x0,s.y*k+y0])}
      let d0=Infinity;
      if(pts.length===1) d0=Math.hypot(x-pts[0][0],y-pts[0][1]);
      for(let i=1;i<pts.length;i++) d0=Math.min(d0,pointSegDist(x,y,pts[i-1][0],pts[i-1][1],pts[i][0],pts[i][1]));
      if(d0<=8) consider(q.system_id,.8+d0/8);
    }
  }
  return best;
}
function clusterAt(x,y){
  const cl=clusterList();if(!cl) return null;
  for(const cc of cl){const rr=(cc.r||(10+Math.sqrt(cc.n)*4.2))+4;if(Math.hypot(x-cc.x,y-cc.y)<=rr) return cc}
  return null;
}
function zoomCluster(cl){
  const w=cv.clientWidth||1,h=cv.clientHeight||1,k=clamp(view.k*2.4,.15,40);
  animateView({k,x:w/2-cl.wx*k,y:h/2-cl.wy*k});
  hoverCluster=null;tip.hidden=true;requestDraw();
}
function gangHitAt(x,y){
  if(wormholeMode||kind==='fight'||!sys.size) return null;
  const k=view.k,x0=view.x,y0=view.y;
  let best=null,bd=10;
  for(const q of st.gangs||[]){
    if(!eventOk(q)) continue;
    const pts=[];
    for(const id of gangPath(q.trail)){const s=sys.get(+id);if(s)pts.push([s.x*k+x0,s.y*k+y0])}
    let d0=Infinity;
    if(pts.length===1) d0=Math.hypot(x-pts[0][0],y-pts[0][1]);
    for(let i=1;i<pts.length;i++) d0=Math.min(d0,pointSegDist(x,y,pts[i-1][0],pts[i-1][1],pts[i][0],pts[i][1]));
    if(d0<=bd){bd=d0;best=q}
  }
  return best;
}
function hoverAt(x,y){
  const clu=clusterAt(x,y);
  const gq=clu?null:gangHitAt(x,y);
  const ev=clu||gq?null:eventHitAt(x,y),best=ev!=null?ev:gq?+gq.system_id:clu?null:nearestAt(x,y,9);
  cv.classList.toggle('over-event',ev!=null||!!gq||!!clu);
  if(best!==hover||clu!==hoverCluster||gq!==hoverGang){hover=best;hoverCluster=clu;hoverGang=gq;requestDraw()}
  showTip(x,y);
}
cv.addEventListener('pointerdown',e=>{
  if(e.pointerType==='mouse'&&e.button!==0) return;
  const [x,y]=local(e);pts.set(e.pointerId,{x,y});downAt={x,y};dragMoved=false;anim=null;
  hover=null;hoverCluster=null;hoverGang=null;tip.hidden=true;cv.classList.remove('over-event');cv.classList.add('dragging');
  try{cv.setPointerCapture(e.pointerId)}catch(err){}
  requestDraw();
});
cv.addEventListener('pointermove',e=>{
  const [x,y]=local(e),p=pts.get(e.pointerId);
  if(p){
    if(pts.size===1){
      if(downAt&&Math.hypot(x-downAt.x,y-downAt.y)>4) dragMoved=true;
      view.x+=x-p.x;view.y+=y-p.y;p.x=x;p.y=y;requestDraw();return;
    }
    let other=null;for(const [id,q] of pts){if(id!==e.pointerId)other=q}
    if(other){
      const oldD=Math.hypot(p.x-other.x,p.y-other.y),newD=Math.hypot(x-other.x,y-other.y);
      const omx=(p.x+other.x)/2,omy=(p.y+other.y)/2,nmx=(x+other.x)/2,nmy=(y+other.y)/2;
      view.x+=nmx-omx;view.y+=nmy-omy;
      if(oldD>0) zoomAt(newD/oldD,nmx,nmy);else requestDraw();
    }
    p.x=x;p.y=y;return;
  }
  hoverAt(x,y);
});
function endPtr(e){
  const wasSingle=pts.size===1&&pts.has(e.pointerId);
  if(pts.has(e.pointerId)){
    pts.delete(e.pointerId);
    try{cv.releasePointerCapture(e.pointerId)}catch(err){}
  }
  if(!pts.size){cv.classList.remove('dragging');downAt=null}
  if(wasSingle&&!dragMoved&&e.type==='pointerup'){
    const [x,y]=local(e),maxPx=e.pointerType==='mouse'?12:24;
    const clu=clusterAt(x,y);
    if(clu){zoomCluster(clu);return}
    const ev=eventHitAt(x,y),best=ev!=null?ev:nearestAt(x,y,maxPx);
    if(best!=null){
      hover=best;
      if(!focusFeedSystem(best,true,'center')){selectCard(best,false);panel()}
      requestDraw();openMapPop(best,x,y);tip.hidden=true;
      cv.classList.toggle('over-event',ev!=null);
    }else{hover=null;hoverGang=null;tip.hidden=true;closeMapPop();cv.classList.remove('over-event');requestDraw()}
  }
}
cv.addEventListener('pointerup',endPtr);
cv.addEventListener('pointercancel',endPtr);
cv.addEventListener('pointerleave',e=>{if(e.pointerType!=='mouse') return;hover=null;hoverCluster=null;hoverGang=null;tip.hidden=true;cv.classList.remove('over-event');requestDraw()});
cv.addEventListener('keydown',e=>{
  const w=cv.clientWidth,h=cv.clientHeight;
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'||e.key==='ArrowUp'||e.key==='ArrowDown'){
    e.preventDefault();anim=null;
    const step=e.shiftKey?160:60;
    if(e.key==='ArrowLeft') view.x+=step;
    else if(e.key==='ArrowRight') view.x-=step;
    else if(e.key==='ArrowUp') view.y+=step;
    else view.y-=step;
    requestDraw();
  }else if(e.key==='+'||e.key==='='||e.key==='Add'){
    e.preventDefault();anim=null;zoomAt(1.35,w/2,h/2);
  }else if(e.key==='-'||e.key==='_'||e.key==='Subtract'){
    e.preventDefault();anim=null;zoomAt(1/1.35,w/2,h/2);
  }else if(e.key==='Home'||e.key==='0'){
    e.preventDefault();anim=null;animateView(fitTarget());
  }else if(e.key==='Enter'||e.key===' '){
    e.preventDefault();
    const ev=eventHitAt(w/2,h/2),id=ev!=null?ev:nearestAt(w/2,h/2,48);
    if(id!=null){
      hover=id;
      if(!focusFeedSystem(id,true,'center')){selectCard(id,false);panel()}
      requestDraw();flyTo(id);openMapPop(id,w/2,h/2);tip.hidden=true;
      cv.classList.toggle('over-event',ev!=null);
    }
  }else if(e.key==='Escape'){
    if(hover!=null||!tip.hidden){
      e.preventDefault();e.stopPropagation();
      hover=null;hoverGang=null;tip.hidden=true;requestDraw();
    }
  }
});
cv.addEventListener('wheel',e=>{
  e.preventDefault();anim=null;
  const [x,y]=local(e),f=clamp(Math.exp(-e.deltaY*0.0012),.5,2);
  zoomAt(f,x,y);
},{passive:false});
cv.addEventListener('dblclick',()=>{anim=null;animateView(fitTarget())});

function onResize(){
  const w=cv.clientWidth,h=cv.clientHeight;if(!w||!h) return;
  if(!fitted){fitted=true;fitView();lastW=w;lastH=h;requestDraw();return}
  if(lastW&&lastH&&(lastW!==w||lastH!==h)){
    const wx=(lastW/2-view.x)/view.k,wy=(lastH/2-view.y)/view.k;
    view.x=w/2-wx*view.k;view.y=h/2-wy*view.k;
  }
  lastW=w;lastH=h;requestDraw();
  renderMapPopPos();
}
if(window.ResizeObserver) new ResizeObserver(onResize).observe($('mapbox'));
window.addEventListener('resize',()=>{onResize();syncTopbarHeight();if(filterOpen) syncFilterA11y()});
syncTopbarHeight();
if(window.ResizeObserver) new ResizeObserver(syncTopbarHeight).observe(document.querySelector('.topbar'));

let sse=null,sseLive=false,sseTs=null,sseRetry=null,sseFails=0;
function startStream(){
  if(!(st.me&&st.me.logged_in&&st.me.full_access)) return;
  if(sse||!window.EventSource) return;
  try{sse=new EventSource('/api/stream')}catch(e){sse=null;return}
  sse.onopen=()=>{sseFails=0;sseLive=true;updateFeed()};
  sse.onmessage=e=>{
    let d=null;try{d=JSON.parse(e.data)}catch(err){}
    if(!d||d.ts==null) return;
    if(sseTs===null){sseTs=+d.ts;return}
    if(+d.ts===sseTs) return;
    sseTs=+d.ts;
    if(!loadBusy) load();
  };
  sse.onerror=()=>{
    sseLive=false;updateFeed();
    if(sse){try{sse.close()}catch(e){} sse=null}
    clearTimeout(sseRetry);
    const delay=Math.min(60000,5000*Math.pow(2,Math.min(sseFails,4)));
    sseFails++;
    sseRetry=setTimeout(startStream,delay);
  };
}
function saveFeedCache(feed){
  try{
    const text=JSON.stringify({at:Date.now(),feed});
    if(text.length>4000000) return;
    localStorage.setItem(CACHE_KEY,text);
  }catch(e){}
}
function restoreFeedCache(){
  if(st.loaded) return;
  try{
    const raw=localStorage.getItem(CACHE_KEY);if(!raw) return;
    const c=JSON.parse(raw),at=+c.at;
    if(!c.feed||!Number.isFinite(at)||Date.now()-at>CACHE_MAX_AGE) return;
    if(!Array.isArray(c.feed.active)||!Array.isArray(c.feed.gangs)) return;
    st={...c.feed,loaded:true,error:false,me:st.me,cached:true};
    lastOkAt=at;
    updateFeed();renderFeedError();panel();updateUpdated();
  }catch(e){}
}
async function load(){
  if(loadBusy) return;
  loadBusy=true;
  let me=st.me||{};
  try{
    const rm=await fetch('/api/me',{cache:'no-store'});
    if(rm.ok) me=await rm.json();
  }catch(e){}
  st.me=me;renderAuth();syncAuthUi();
  if(savedReportId) loadSavedReport();
  if(!me.logged_in){
    loadBusy=false;clearTimeout(loadTimer);loadTimer=setTimeout(load,30000);updateFeed();renderFeedError();updateTimers();return;
  }
  if(!me.full_access){
    loadBusy=false;clearTimeout(loadTimer);loadTimer=setTimeout(load,15000);updateFeed();renderFeedError();updateTimers();return;
  }
  restoreFeedCache();
  startStream();
  if(!sys.size) loadMap();
  if(!newsLoaded) loadNews();
  try{
    const rf=await fetch('/api/fights',{cache:'no-store'});
    if(!rf.ok) throw new Error('fights '+rf.status);
    const fights=await rf.json(),prev=st;
    const eventKeys=data=>new Set([...(data.active||[]),...(data.gangs||[]),...(data.camps||[])].map(o=>eventKind(o)+':'+(+o.system_id||0)));
    const feedEl=$('list'),atTop=!feedEl||feedEl.scrollTop<=4;
    if(prev.loaded&&feedMode==='active'&&!atTop){
      const oldKeys=eventKeys(prev),fresh=eventKeys(fights);
      let added=0;for(const k of fresh) if(!oldKeys.has(k)) added++;
      newEventsCount=added?Math.max(newEventsCount,added):newEventsCount;
    }
    const hadCache=!!(prev.cached&&prev.loaded);
    const freshEmpty=!(Array.isArray(fights.active)&&fights.active.length)&&!(Array.isArray(fights.gangs)&&fights.gangs.length);
    if(hadCache&&!fights.feed_ok&&freshEmpty){
      st={...prev,...fights,active:prev.active,gangs:prev.gangs,heat:prev.heat,heat_by:prev.heat_by,
          names:{...(prev.names||{}),...(fights.names||{})},loaded:true,error:false,me:prev.me,cached:true};
    }else{
      lastOkAt=Date.now();
      st={...fights,loaded:true,error:false,me:prev.me,cached:false};
      saveFeedCache(fights);
    }
    if(loginFlag&&me&&me.logged_in&&me.system_id&&!meFlew){
      meFlew=true;
      if(sys.size) flyTo(me.system_id);else pendingFly=+me.system_id;
    }
    if(!origin&&radius>0&&me&&me.logged_in&&me.system_id&&sys.has(+me.system_id)){
      origin=+me.system_id;search.value=info(origin).name;applyRadius();
    }
    renderAuth();updateFeed();renderFeedError();panel();requestDraw();
    if(statusPopEl&&!statusPopEl.hidden) loadStatus(false);
    if(savedReportId) loadSavedReport();else openPendingShare();
    if(!$('helpModal').hidden) renderHelp();
  }catch(e){
    st.error=true;updateFeed();
    if(!st.loaded) $('sum').textContent='Сервер не отвечает.';
    panel();
  }finally{
    loadBusy=false;
    clearTimeout(loadTimer);
    const wait=sseLive?30000:POLL_MS;
    retryAt=Date.now()+wait;
    loadTimer=setTimeout(load,wait);
    renderFeedError();updateTimers();
  }
}

const logo=$('dsLogo'),fb=$('logoFallback');
function logoFail(){if(logo){logo.hidden=true;logo.style.display='none'}if(fb)fb.hidden=false}
if(logo){logo.addEventListener('error',logoFail);if(logo.complete&&logo.naturalWidth===0) logoFail()}

let initialTheme='dark';
try{initialTheme=localStorage.getItem('zames-theme')||'dark'}catch(e){}
syncModeUi();
syncBrMode();
setFilterOpen(filterOpen,false,false);
applyTheme(initialTheme);
syncCalm();
syncSettings();
loadMeta();
load();
syncNewsTabs();
renderPresets();
setInterval(()=>{if(st.me&&st.me.full_access) loadNews()},30*60*1000);
setInterval(updateTimers,1000);
setInterval(()=>{
  if(document.hidden||reduceMotion()) return;
  const hasFights=kind!=='gang'&&(st.active||[]).some(f=>eventOk(f));
  const hasGangs=kind!=='fight'&&(st.gangs||[]).some(q=>eventOk(q));
  const hasCamps=kind==='all'&&(st.camps||[]).some(c=>eventOk(c));
  if(hasFights||hasGangs||hasCamps) requestDraw();
},120);
updateFeed();
panel();
updateTimers();

if("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(()=>{});
