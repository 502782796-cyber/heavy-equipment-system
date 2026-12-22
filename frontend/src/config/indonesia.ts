// 印尼岛屿/区域配置：可视大屏地图、项目地址选择共用
export interface IslandCity {
  city: string        // 城市（中文）
  cityEn: string      // 城市（英文/印尼文）
  lat: number
  lng: number
}

export interface Island {
  name: string        // 岛屿/区域名（i18n key，中文）
  color: string       // 大屏标记/图例颜色
  center: [number, number]  // 地图聚焦中心 [lat, lng]
  cities: IslandCity[]
}

export const ISLANDS: Island[] = [
  {
    name: '爪哇', color: '#f5a623', center: [-7.5, 110.5],
    cities: [
      { city: '雅加达', cityEn: 'Jakarta', lat: -6.2088, lng: 106.8456 },
      { city: '万隆', cityEn: 'Bandung', lat: -6.9175, lng: 107.6191 },
      { city: '泗水', cityEn: 'Surabaya', lat: -7.2575, lng: 112.7521 },
      { city: '三宝垄', cityEn: 'Semarang', lat: -7.0050, lng: 110.4168 },
      { city: '日惹', cityEn: 'Yogyakarta', lat: -7.7956, lng: 110.3695 },
      { city: '外南梦', cityEn: 'Banyuwangi', lat: -8.2231, lng: 114.3682 },
    ]
  },
  {
    name: '苏门答腊', color: '#2dd4bf', center: [0.5, 101],
    cities: [
      { city: '棉兰', cityEn: 'Medan', lat: 3.5952, lng: 98.6722 },
      { city: '巨港', cityEn: 'Palembang', lat: -2.9905, lng: 104.7566 },
      { city: '占碑', cityEn: 'Jambi', lat: -1.6101, lng: 103.6131 },
      { city: '北干巴鲁', cityEn: 'Pekanbaru', lat: 0.5071, lng: 101.4478 },
      { city: '班达楠榜', cityEn: 'Bandar Lampung', lat: -5.3971, lng: 105.2668 },
      { city: '巴东', cityEn: 'Padang', lat: -0.9471, lng: 100.4172 },
    ]
  },
  {
    name: '加里曼丹', color: '#4a9eff', center: [-1.5, 114.5],
    cities: [
      { city: '巴厘巴板', cityEn: 'Balikpapan', lat: -1.2416, lng: 116.8529 },
      { city: '马辰', cityEn: 'Banjarmasin', lat: -3.3186, lng: 114.5944 },
      { city: '三马林达', cityEn: 'Samarinda', lat: -0.4948, lng: 117.1436 },
      { city: '帕朗卡拉亚', cityEn: 'Palangka Raya', lat: -2.2136, lng: 113.9108 },
      { city: '坤甸', cityEn: 'Pontianak', lat: -0.0263, lng: 109.3425 },
      { city: '打拉根', cityEn: 'Tarakan', lat: 3.3005, lng: 117.6326 },
    ]
  },
  {
    name: '苏拉威西', color: '#a78bfa', center: [-2.5, 120.5],
    cities: [
      { city: '望加锡', cityEn: 'Makassar', lat: -5.1477, lng: 119.4327 },
      { city: '莫罗瓦利', cityEn: 'Morowali', lat: -2.6500, lng: 121.9000 },
      { city: '帕卢', cityEn: 'Palu', lat: -0.8917, lng: 119.8707 },
      { city: '万鸦老', cityEn: 'Manado', lat: 1.4748, lng: 124.8421 },
      { city: '肯达里', cityEn: 'Kendari', lat: -3.9455, lng: 122.4989 },
      { city: '哥伦打洛', cityEn: 'Gorontalo', lat: 0.5435, lng: 123.0568 },
    ]
  },
  {
    name: '巴厘岛', color: '#ff7eb3', center: [-8.4, 115.2],
    cities: [
      { city: '登巴萨', cityEn: 'Denpasar', lat: -8.6703, lng: 115.2191 },
      { city: '新加拉惹', cityEn: 'Singaraja', lat: -8.1120, lng: 115.0882 },
    ]
  },
  {
    name: '努沙登加拉', color: '#fda4af', center: [-8.6, 120.5],
    cities: [
      { city: '马塔兰', cityEn: 'Mataram', lat: -8.5833, lng: 116.1167 },
      { city: '古邦', cityEn: 'Kupang', lat: -10.1772, lng: 123.5970 },
      { city: '英德', cityEn: 'Ende', lat: -8.8432, lng: 121.6604 },
    ]
  },
  {
    name: '马鲁古', color: '#ffc84d', center: [-1.5, 128.5],
    cities: [
      { city: '安汶', cityEn: 'Ambon', lat: -3.6954, lng: 128.1814 },
      { city: '特尔纳特', cityEn: 'Ternate', lat: 0.7893, lng: 127.3659 },
      { city: '奥比岛', cityEn: 'Pulau Obi', lat: -1.5838, lng: 127.6803 },
    ]
  },
  {
    name: '巴布亚', color: '#ef5350', center: [-3, 137],
    cities: [
      { city: '查亚普拉', cityEn: 'Jayapura', lat: -2.5916, lng: 140.6690 },
      { city: '索龙', cityEn: 'Sorong', lat: -0.8762, lng: 131.2526 },
      { city: '马老奇', cityEn: 'Merauke', lat: -8.4932, lng: 140.4018 },
      { city: '法克法克', cityEn: 'Fakfak', lat: -2.9264, lng: 132.2964 },
      { city: '蒂米卡', cityEn: 'Timika', lat: -4.5438, lng: 136.8852 },
    ]
  },
  {
    name: '廖内群岛', color: '#5eead4', center: [1.1, 104],
    cities: [
      { city: '巴淡岛', cityEn: 'Batam', lat: 1.0489, lng: 104.0333 },
      { city: '丹戎槟榔', cityEn: 'Tanjung Pinang', lat: 0.9186, lng: 104.4508 },
      { city: '卡里汶', cityEn: 'Karimun', lat: 1.0542, lng: 103.4341 },
    ]
  },
  {
    name: '邦加勿里洞', color: '#93c5fd', center: [-2.5, 106.5],
    cities: [
      { city: '邦加槟港', cityEn: 'Pangkal Pinang', lat: -2.1316, lng: 106.1169 },
      { city: '丹戎潘丹', cityEn: 'Tanjung Pandan', lat: -2.7497, lng: 107.6498 },
    ]
  },
]

// 岛屿名 → 岛屿配置
export const islandByName = (name: string) => ISLANDS.find(i => i.name === name)

// 生成地址文本：印度尼西亚 {岛屿} {城市}
export const buildAddress = (island: string, city: string) => {
  if (!island || !city) return ''
  return `印度尼西亚 ${island} ${city}`
}

// 根据岛屿+城市查坐标
export const findCoord = (island: string, city: string): { lat: number; lng: number } | null => {
  const isl = islandByName(island)
  if (!isl) return null
  const c = isl.cities.find(x => x.city === city || x.cityEn === city)
  return c ? { lat: c.lat, lng: c.lng } : null
}
