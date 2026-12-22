// 工具函数：清理参数中的 undefined 值并处理日期格式
export function cleanParams(params: any[]): any[] {
  return params.map(param => {
    // 处理 undefined
    if (param === undefined) {
      return null;
    }
    
    // 处理 Date 对象或 ISO 字符串
    if (typeof param === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(param)) {
      return new Date(param).toISOString().slice(0, 19).replace('T', ' ');
    }
    
    return param;
  });
}

// 工具函数：递归清理对象中的 undefined 值
export function cleanObject(obj: any): any {
  if (obj === null || obj === undefined) {
    return null;
  }
  
  if (Array.isArray(obj)) {
    return obj.map(item => cleanObject(item));
  }
  
  if (typeof obj === 'object') {
    const cleaned: any = {};
    for (const key in obj) {
      if (Object.prototype.hasOwnProperty.call(obj, key)) {
        cleaned[key] = cleanObject(obj[key]);
      }
    }
    return cleaned;
  }
  
  // 处理 ISO 日期字符串
  if (typeof obj === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(obj)) {
    return new Date(obj).toISOString().slice(0, 19).replace('T', ' ');
  }
  
  return obj;
}
