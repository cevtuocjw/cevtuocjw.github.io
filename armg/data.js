export const modules = [
  {
    id: 1, group: '远控交互', name: '远控操作台', abbr: 'ROS / OAS', en: 'Remote Operating Station',
    short: '一人多机 · 三/四屏 · 视频自动切屏',
    summary: '远程操作台由操作电脑、三至四块显示器、远程 IO 模块、主令手柄与急停按钮组成。OAS 显示设备状态、任务与报警，CCTV 客户端按大车、小车、起升的工况自动切换画面。',
    steps: ['登录并绑定待作业设备', 'CCTV 随大车 / 小车 / 起升状态自动切屏', '手柄完成抓放或异常干预，操作记录留痕'],
    metrics: ['一人多机', '20+ 路 1080P', '视频延时 <200ms'],
    note: '三块屏幕：OAS 监控画面 1 块 + CCTV 视频 2 块；语音麦克风接入机上广播。',
    anchor: [-40, 3.4, 34], camera: { pos: [-33, 8.2, 51], target: [-40, 2.0, 34] }, parts: ['control'], effect: 1
  },
  {
    id: 2, group: '中控调度 + 机上自动化', name: '中控与单机自动化', abbr: 'ECS / ACCS', en: 'Equipment Control & Automatic Crane Control',
    short: 'TOS 指令拆解 → 机构轨迹 → PLC 执行',
    summary: 'ECS 接收 TOS 作业指令并按设备状态分配，ACCS 将指令分解为大车、小车、起升、吊具的动作序列，由机上 PLC 执行并回传结果。',
    steps: ['ECS 接收 TOS 指令，按设备状态分配任务', 'ACCS 计算轨迹与安全联锁条件', '底层 PLC 执行，状态与结果回传 TOS'],
    metrics: ['4 种作业模式', 'Siemens S7-1500 / OPC-UA', '状态实时回传'],
    note: '覆盖堆场全自动、集卡半自动、列车半自动与本地司机室四种模式。',
    anchor: 'trolleyTop', camera: { pos: [42, 31, 54], target: [0, 12, 2] }, parts: ['gantry', 'trolley', 'spreader', 'bogies', 'container'], effect: 2
  },
  {
    id: 3, group: '机上自动化', name: '三机构定位与校验', abbr: 'GPVS / TPVS / HPVS', en: 'Gantry / Trolley / Hoist Positioning',
    short: '编码器 + FLAG 板 / 凸轮 / 激光双重校验',
    summary: '大车、小车、起升位置由绝对编码器实时测量，并以轨道旁 FLAG 校验板、凸轮限位与激光测距作为第二路独立校验；偏差超限即报警、限速或停机。',
    steps: ['绝对编码器实时读取位置', 'FLAG 板 / 凸轮 / 激光独立校验', '偏差超限报警、限速或停机'],
    metrics: ['大车 ≤3cm', '小车 ≤2cm', '起升 ≤5cm'],
    note: '大车轨道每贝位设 FLAG 校验板；起升采用编码器与凸轮限位双重校验。',
    anchor: [5.0, 1.3, 19], camera: { pos: [15, 4.6, 28], target: [4.6, 1.4, 19] }, parts: ['bogies'], effect: 3
  },
  {
    id: 4, group: '安全防护', name: '大车防撞系统', abbr: 'GTPS', en: 'Gantry Travelling Protection System',
    short: '视频分类 + 激光/雷达测距 · 分级减速/急停',
    summary: '四个支腿安装摄像机与激光雷达：视觉负责障碍物分类，激光点云在标定范围内测距并计算移动方向，按距离分级报警、减速或急停。',
    steps: ['支腿视觉识别障碍物类别（人 / 车 / 异物）', '激光雷达对已识别目标测距并计算移动方向', 'PLC 分级减速或急停，硬件回路冗余'],
    metrics: ['测距 40m', '识别 ≥99%', '响应 <150ms', '误报 <5 次/台/天'],
    note: '摄像机分类结果为主判据，激光雷达扫描范围与摄像机视野标定融合。',
    anchor: [-5.4, 3.8, -19], camera: { pos: [-30, 11, -9], target: [-4, 2.4, -19] }, parts: ['gtps'], effect: 4
  },
  {
    id: 5, group: '安全防护', name: '箱区扫描 / 防打保龄', abbr: 'SPS / LCPS', en: 'Stack Profiling System',
    short: '2–4 台激光扫描 · 轨迹预测 · 限速/制动',
    summary: '小车下方的激光扫描仪实时扫描本贝位箱形轮廓，结合 ACCS 工况预测吊具运行轨迹；预测轨迹与箱形轮廓相交时报警、限速或制动。',
    steps: ['激光扫描本贝位 / 邻贝位箱形轮廓', '结合小车、起升位置预测吊具轨迹', '发现相交风险 → 报警并限速 / 制动'],
    metrics: ['2–4 台激光', '轨迹预测联锁', '邻贝扫描选配'],
    note: '扫描轮廓与堆场数据库比对，防止吊具碰箱、打保龄。',
    anchor: 'trolleyUnder', camera: { pos: [15, 17, 22], target: [0, 14.5, 7] }, parts: ['trolley'], effect: 5
  },
  {
    id: 6, group: '机上自动化', name: '吊具姿态检测', abbr: 'SDS', en: 'Spreader Detection System',
    short: '双目视觉 + 6 个位姿灯 · 实时三维姿态',
    summary: '吊具两侧各安装 3 个位姿灯，正上方小车底安装 2 台相机组成双目视觉：匹配特征点、计算视差、三角测量得到吊具三维姿态，为自动着箱提供微调依据。',
    steps: ['位姿灯发光，小车底双目相机同步拍摄', '匹配特征点并计算视差', '三角测量得到吊具三维姿态'],
    metrics: ['双目视觉', '6 个位姿灯', '实时姿态反馈'],
    note: '影响自动着箱与防摇控制，是堆场全自动抓放的基础输入。',
    anchor: 'spreader', camera: { pos: [15, 20.5, 25], target: [0, 19.2, 7] }, parts: ['spreader'], effect: 6
  },
  {
    id: 7, group: '机上自动化', name: '自动抓放箱', abbr: 'TDS', en: 'Target Detection / Auto Stacking & Landing',
    short: '6×2D 激光 + 4 相机 · 堆场全自动抓放',
    summary: '吊具 6 台 2D 激光测距获取目标高度与偏摆，四角相机识别首层箱位标志线；PLC 在接近目标时智能减速，吊具微动对位后开闭锁。',
    steps: ['2D 激光测量高度与偏摆', '相机识别目标箱位 / 地面标志线', '智能减速 + 吊具微动对位 + 开闭锁'],
    metrics: ['6×2D 激光 + 4 相机', '堆场全自动抓放', '智能减速 / 微动'],
    note: '抓箱、放箱均在安全作业区内自动完成，是堆场全自动的核心闭环。',
    anchor: 'spreader', camera: { pos: [13, 12.5, 19], target: [0, 9.5, 4] }, parts: ['spreader', 'container'], effect: 7
  },
  {
    id: 8, group: '安全防护', name: '集卡引导 · 防砸 · 防吊起', abbr: 'CPS / THPS / ATL', en: 'Chassis Positioning · Header Protection · Anti-Truck Lifting',
    short: '引导 ±20mm · 防砸车头 · 防吊起检测',
    summary: '门腿激光扫描仪扫描作业车道来车，识别空载、20 尺、双 20 尺、40 尺轮廓，通过门腿 LED 屏引导集卡停靠到 ±20mm；吊具下降时保护车头，起升时检测拖板是否被带起。',
    steps: ['门腿激光扫描来车轮廓并显示引导', '到位后锁定安全作业区', '起升过程检测拖板是否随箱带起 → 联锁停机'],
    metrics: ['引导 ±20mm', '偏斜检测 0.5°', '防砸 <0.5m 联锁', '防吊起 40cm 检测'],
    note: '引导屏与激光扫描仪安装在门腿面向车道一侧；偏角检测重复性精度 0.5°。',
    anchor: [4.6, 5.6, 20.4], camera: { pos: [18, 8, 44], target: [0, 2.8, 25] }, parts: ['cps'], effect: 8
  },
  {
    id: 9, group: '安全防护 + 现场识别', name: 'F-TR 锁监控 / 列车定位', abbr: 'FLPS / TCPS', en: 'F-TR Lock Protection / Train Car Positioning',
    short: '横跨梁球机 + 2D 扫描 + RFID · 多级解锁确认',
    summary: '横跨梁上的球机监视列车 F-TR 锁头；2D 扫描完成车厢初定位与精定位，RFID 读取车底电子标签推算每节车厢坐标；提箱时采用解锁流程、激光测距、称重与视频多级确认。',
    steps: ['RFID + 2D 扫描完成车厢初定位', '大车到车厢位后 2D 扫描精定位', '提箱时球机监视锁头并分级暂停确认'],
    metrics: ['横跨梁球机', '2D 扫描 + RFID', '激光测距 / 称重 / 视频多级确认'],
    note: '防止列车作业挂锁、带车吊起；支持平板车与高邦车。',
    anchor: [-1.4, 5.0, -18.4], camera: { pos: [18, 11, -41], target: [3, 1.6, -25] }, parts: ['flps'], effect: 9
  },
  {
    id: 10, group: '现场识别', name: '装卸智能识别', abbr: 'OCR / 车号 / 车顶号', en: 'PLC-Triggered AI Recognition',
    short: 'PLC 触发 · 地梁/吊具/小车底相机 · 边缘 AI · 5G 回传',
    summary: '触发模块通过网口读取轨道吊 PLC 的小车位置、吊具位置与锁扣状态，判断作业类型与抓拍时机。相机按安装位置分工：地梁分层相机拍车皮号，吊具四角相机拍箱号 / ISO / 箱门，小车底相机拍堆箱位留存，两侧梁球机拍集卡车顶号；AI 微服务器部署在电气房内，结果与图片经 5G 回传 TOS / TCS。',
    steps: ['PLC 数据判断吊具位置、锁扣与箱型（长箱 / 短箱 / 多箱）', '地梁分层相机抓拍车号（距轨面 1.2–2.5m / 2.5–3m）', '吊具四角相机抓拍箱号、ISO 与箱门朝向（6 张以内）', '小车底相机在解锁时抓拍堆箱位照片', '机上 AI 微服务器完成识别，结构化数据与图片经 5G 回传'],
    metrics: ['箱号 ≥98%', '响应 ≤2s', 'AI 微服务器部署于电气房', '结果经 5G 回传'],
    note: '机上设备以光纤 / 以太网有线连接，与 PLC 的对接在本地有线完成；识别后端数据服务对接铁科平台等外部系统。',
    anchor: [2.6, 2.9, -18.6], camera: { pos: [26, 8.5, -13], target: [0, 3.2, -23] }, parts: ['ocr'], effect: 10
  },
  {
    id: 11, group: '远控交互', name: 'CCTV · 语音 · 门禁', abbr: 'CCTV / Audio / Access', en: 'Video, Audio & Access Control',
    short: '20+ 路视频 · IP 广播 · 登机计数联锁',
    summary: '摄像机分布在小车前后、吊具四角、门腿股道侧与车道侧、大车轨道方向及电气房；视频按工况自动切屏并集中存储不少于 7 天。中控通过麦克风与机上广播喊话；登机口设门禁刷卡与人员计数，人员清零才允许远控。',
    steps: ['视频按作业状态自动切换 / 存储（≥7 天）', '中控通过 IP 广播与现场对话', '登机刷卡计数，人员未清零禁止远控'],
    metrics: ['20+ 路 1080P', '延时 <200ms', '存储 ≥7 天', '人员计数联锁'],
    note: '吊具电缆更换为带光纤型号以保证视频延时；摄像机均为网络高清 1080P。',
    anchor: 'cabin', camera: { pos: [-21, 18.5, 31], target: [-2, 15, 9] }, parts: ['cabin', 'cctv'], effect: 11
  },
  {
    id: 12, group: '现场识别 / 平台底座', name: '5G 无线与机上网络', abbr: '5G / Fiber / Wireless AP', en: 'On-Crane Network & Wireless Backhaul',
    short: '电气房屋顶 5G CPE · 机上光纤/以太网 · 吊具无线 AP',
    summary: '龙门吊与后端机房之间不设光缆，采用运营商 5G 网络回传；5G CPE 与室外天线安装在电气房屋顶。机上摄像机、AI 微服务器、PLC 之间全部采用光纤或以太网有线连接，线缆沿主梁桥架敷设至电气房；吊具相机与小车之间通过吊具无线 AP 连接，核心交换双网冗余。',
    steps: ['电气房屋顶 5G CPE 与天线接入运营商网络', '机上光纤 / 以太网连接 PLC、AI 微服务器与相机', '吊具无线 AP 回传吊具相机视频，双网冗余'],
    metrics: ['5G 回传', '电气房屋顶 CPE', '吊具无线 AP', '断网安全停机'],
    note: '电气房内集中部署 AI 微服务器与网络机柜；地面 5G 基站与光纤接入柜由运营商 / 业主提供。',
    anchor: [7.2, 27.6, 22], camera: { pos: [30, 23, 50], target: [10.5, 12, 26.5] }, parts: ['network'], effect: 12
  }
];

export const scenarios = {
  yard: {
    name: '堆场全自动', sub: 'YARD AUTO', focus: 7,
    ids: [2, 3, 5, 6, 7],
    steps: ['TOS 指令拆解', '大车 / 小车定位', 'SPS + SDS 对位', 'TDS 抓箱', '自动放箱回传'],
    camera: { pos: [44, 24, 54], target: [0, 11, 0] }
  },
  truck: {
    name: '集卡半自动', sub: 'TRUCK SEMI', focus: 8,
    ids: [1, 2, 3, 4, 6, 7, 8, 10, 11],
    steps: ['集卡驶入车道', 'CPS 引导停准', 'ATL / THPS 校验', '远控确认抓箱', '吊具上升释放'],
    camera: { pos: [24, 11, 52], target: [0, 3.2, 21] }
  },
  train: {
    name: '列车半自动', sub: 'TRAIN SEMI', focus: 9,
    ids: [1, 2, 3, 6, 7, 9, 10, 11],
    steps: ['列车定位 TCPS', '车号 / 箱号校验', '大车对位车厢', 'F-TR 解锁确认', '放箱回传 TOS'],
    camera: { pos: [23, 9.5, -42], target: [0, 2.6, -24] }
  },
  safety: {
    name: '安全链', sub: 'SAFETY CHAIN', focus: 4,
    ids: [4, 5, 6, 8, 9, 11],
    steps: ['大车行走', 'GTPS 探测人员进入', '分级减速', 'SPS / SDS 防护', '安全停机'],
    camera: { pos: [-27, 14, -36], target: [0, 2.2, -17] }
  },
  free: {
    name: '自由探索', sub: 'FREE EXPLORE',
    ids: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    steps: [], camera: null
  }
};

export const archGroups = [
  {
    key: '中控调度群', en: 'CONTROL & DISPATCH', desc: '接 TOS 任务，拆解到每台设备、每个动作，并管理设备与数据。',
    modules: [
      { no: '01', name: '设备控制系统', abbr: 'ECS', desc: '接收 TOS 任务，按设备状态分配并拆解动作', map: 2 },
      { no: '02', name: '远程起重机管理系统', abbr: 'RCMS / CMS', desc: '设备状态、故障诊断、维护与报表', map: 2 }
    ]
  },
  {
    key: '远控交互群', en: 'REMOTE OPERATION', desc: '远程操作台、人机界面、视频语音与机上网络。',
    modules: [
      { no: '03', name: '远控操作台', abbr: 'ROS', desc: '一人多机，手柄 + 三/四屏 + 视频自动切屏', map: 1 },
      { no: '04', name: '操作台人机界面', abbr: 'OAS', desc: '任务、设备、故障、OCR 结果一屏呈现', map: 1 },
      { no: '18', name: '网络与交互设施', abbr: 'CCTV / 5G / Access', desc: '20+ 路视频、IP 广播、门禁计数、5G 与机上网络', map: 12 }
    ]
  },
  {
    key: '机上自动化群', en: 'ON-CRANE AUTOMATION', desc: '把指令变成大车、小车、起升、吊具的精确动作。',
    modules: [
      { no: '05', name: '单机自动化控制系统', abbr: 'ACCS', desc: '指令分解为大车 / 小车 / 起升 / 吊具动作', map: 2 },
      { no: '06', name: '三机构定位与校验', abbr: 'GPVS / TPVS / HPVS', desc: '大车 3cm、小车 2cm、起升 5cm，双重校验', map: 3 },
      { no: '07', name: '吊具姿态检测', abbr: 'SDS', desc: '双目视觉 + 6 个位姿灯，实时解算吊具三维姿态', map: 6 },
      { no: '08', name: '自动抓放箱系统', abbr: 'TDS', desc: '6×2D 激光 + 4 相机，堆场内全自动抓放', map: 7 }
    ]
  },
  {
    key: '安全防护群', en: 'SAFETY CHAIN', desc: '独立探测、独立报警、联锁停机。',
    modules: [
      { no: '09', name: '大车防撞系统', abbr: 'GTPS', desc: '视频分类 + 激光雷达测距，分级减速 / 急停', map: 4 },
      { no: '10', name: '箱区扫描 / 防打保龄', abbr: 'SPS / LCPS', desc: '扫描本贝 / 邻贝轮廓，预测吊具轨迹防碰箱', map: 5 },
      { no: '11', name: '集卡引导定位', abbr: 'CPS', desc: '门腿激光识别车 / 箱轮廓，引导停车 ±20mm', map: 8 },
      { no: '12', name: '防砸车头系统', abbr: 'THPS', desc: '吊具下降时保护集卡车头', map: 8 },
      { no: '13', name: '集卡防吊起系统', abbr: 'ATL / CLPS', desc: '检测拖板与箱底是否分离，未分离禁止起升', map: 8 },
      { no: '14', name: 'F-TR 锁 / 列车定位', abbr: 'FLPS / TCPS', desc: '横跨梁球机监测锁头 + 2D 扫描 / RFID 定位', map: 9 }
    ]
  },
  {
    key: '现场识别群', en: 'FIELD RECOGNITION', desc: '箱、车、列车的自动识别与校验，识别结果回写 TOS。',
    modules: [
      { no: '15', name: '装卸智能识别', abbr: 'OCR / 车号 / 车顶号', desc: 'PLC 触发抓拍，箱号 / ISO / 车号 / 箱门，≥98%、≤2s', map: 10 },
      { no: '16', name: '堆箱位识别 / 堆场标定', abbr: 'YCM / CSPRS', desc: '标定区 / 行 / 排 / 层，定位终端 + 小车底相机校验', map: 10 },
      { no: '17', name: '列车入场检测', abbr: 'RCNRS', desc: '股道入场检测车厢号、载箱箱号及顺位关系', map: 9 }
    ]
  }
];

export const safetyItems = [
  { no: '01', abbr: 'GTPS', name: '大车防撞', desc: '支腿摄像机分类 + 激光雷达测距，40m 探测，分级减速 / 急停。', metric: '识别 ≥99% · <150ms' },
  { no: '02', abbr: 'SPS / LCPS', name: '箱区扫描', desc: '扫描本贝 / 邻贝箱形轮廓，预测吊具轨迹防碰箱。', metric: '2–4 台激光 · 轨迹预测' },
  { no: '03', abbr: 'SDS', name: '吊具姿态', desc: '小车底双目相机 + 吊具 6 个位姿灯实时解算三维姿态。', metric: '双目视觉 · 实时反馈' },
  { no: '04', abbr: 'CPS / THPS', name: '集卡引导 / 防砸', desc: '门腿激光引导停车 ±20mm；吊具下降保护车头。', metric: '±20mm · <0.5m 联锁' },
  { no: '05', abbr: 'ATL / CLPS', name: '集卡防吊起', desc: '检测拖板与箱底是否分离，未分离禁止起升。', metric: '40cm 起升距离内检测' },
  { no: '06', abbr: 'FLPS / TCPS', name: 'F-TR 锁 / 列车定位', desc: '横跨梁球机监视锁头；2D 扫描 + RFID 定位车厢。', metric: '激光 / 称重 / 视频多级确认' },
  { no: '07', abbr: 'TDS', name: '自动抓放', desc: '6×2D 激光 + 4 相机识别目标位，智能减速微动。', metric: '堆场全自动抓放' },
  { no: '08', abbr: 'ACCESS / E-STOP', name: '门禁与急停', desc: '登机刷卡计数，人员清零才可远控；急停接入安全链。', metric: '人员计数联锁' }
];
