#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
重型设备管理系统 - Excel 数据导入脚本
从 shebei.xlsx 读取设备数据并生成 SQL 导入语句
"""

import zipfile
import xml.etree.ElementTree as ET
from datetime import datetime
import re

def parse_excel(filepath):
    """解析 Excel 文件（xlsx 格式）"""
    z = zipfile.ZipFile(filepath, 'r')
    
    # 读取共享字符串
    shared_strings = []
    with z.open('xl/sharedStrings.xml') as f:
        tree = ET.parse(f)
        root = tree.getroot()
        ns = {'ss': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
        for si in root.findall('.//ss:si', ns):
            t = si.find('ss:t', ns)
            if t is not None:
                shared_strings.append(t.text if t.text else '')
            else:
                texts = si.findall('.//ss:t', ns)
                shared_strings.append(''.join([t.text for t in texts if t.text]))
    
    # 读取工作表
    rows = []
    with z.open('xl/worksheets/sheet1.xml') as f:
        tree = ET.parse(f)
        root = tree.getroot()
        ns = {'ss': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
        
        for row in root.findall('.//ss:row', ns):
            row_data = []
            for cell in row.findall('ss:c', ns):
                cell_type = cell.get('t')
                v = cell.find('ss:v', ns)
                if v is not None:
                    if cell_type == 's':  # 共享字符串
                        idx = int(v.text)
                        row_data.append(shared_strings[idx] if idx < len(shared_strings) else '')
                    else:
                        row_data.append(v.text)
                else:
                    row_data.append('')
            if row_data:
                rows.append(row_data)
    
    return rows

def excel_date_to_python(excel_date):
    """将 Excel 日期（序列号）转换为 Python 日期"""
    if not excel_date or excel_date == '':
        return None
    try:
        # Excel 日期是从 1899-12-30 开始的天数
        excel_serial = float(excel_date)
        if excel_serial < 0:
            return None
        from datetime import timedelta, datetime
        base_date = datetime(1899, 12, 30)
        result_date = base_date + timedelta(days=excel_serial)
        return result_date.strftime('%Y-%m-%d')
    except:
        return None

def clean_text(text):
    """清理文本数据"""
    if not text:
        return ''
    # 去除首尾空白和换行
    text = str(text).strip()
    # 替换多余的空白
    text = re.sub(r'\s+', ' ', text)
    return text

def escape_sql(text):
    """转义 SQL 字符串中的特殊字符"""
    if not text:
        return ''
    # 转义单引号
    text = str(text).replace("'", "''")
    return text

def map_status(status_text):
    """映射设备状态到系统状态码"""
    if not status_text:
        return '使用正常'
    status_text = clean_text(status_text)
    if '使用正常' in status_text or '正常' in status_text:
        return '使用正常'
    elif '故障' in status_text or 'RUSAK' in status_text.upper():
        return '故障'
    elif '闲置' in status_text or 'IDLE' in status_text.upper():
        return '闲置中'
    return status_text

def generate_sql(rows, output_file):
    """生成 SQL 插入语句"""
    # 跳过表头（第一行）
    headers = rows[0]
    data_rows = rows[1:]
    
    print(f"表头字段：{headers}")
    print(f"数据行数：{len(data_rows)}")
    
    sql_statements = []
    used_equip_ids = {}  # 跟踪已使用的设备 ID
    
    for i, row in enumerate(data_rows):
        # 确保行有足够的列
        while len(row) < 19:
            row.append('')
        
        # 提取字段（根据 Excel 列顺序）
        seq_no = clean_text(row[0])  # 序号
        equip_name = clean_text(row[1])  # 设备名称
        model = clean_text(row[2])  # 设备型号
        brand = clean_text(row[3])  # 品牌
        vin = clean_text(row[4])  # 车辆识别代号
        engine_no = clean_text(row[5])  # 发动机编号
        chassis_no = clean_text(row[6])  # 底盘号
        equip_id = clean_text(row[7])  # 设备编码
        unit_name = clean_text(row[8])  # 型号 NAMA UNIT
        tonnage = clean_text(row[9])  # 吨位
        qty = clean_text(row[10])  # 数量
        purchase_date = excel_date_to_python(row[11])  # 采购日期
        prod_year = clean_text(row[12])  # 生产年份
        usage_date = excel_date_to_python(row[13])  # 使用日期
        location = clean_text(row[14])  # 地点
        customer = clean_text(row[15])  # 客户名称
        status = map_status(row[16])  # 设备情况
        standby_date = excel_date_to_python(row[17])  # 开始待机
        remarks = clean_text(row[18])  # 备注
        
        # 跳过空行
        if not equip_name and not equip_id:
            continue
        
        # 生成/处理设备 ID（确保唯一性）
        if not equip_id:
            equip_id = f"EQUIP-{seq_no.zfill(4)}" if seq_no else f"EQUIP-{i+1:04d}"
        
        # 检查设备 ID 是否已使用，如果已使用则添加后缀
        original_equip_id = equip_id
        counter = 1
        while equip_id in used_equip_ids:
            if original_equip_id.startswith('EQUIP-'):
                equip_id = f"EQUIP-{seq_no.zfill(4)}-{counter}" if seq_no else f"EQUIP-{i+1:04d}-{counter}"
            else:
                equip_id = f"{original_equip_id}-{counter}"
            counter += 1
        used_equip_ids[equip_id] = True
        
        # 处理数量
        try:
            qty_int = int(float(qty)) if qty else 1
        except:
            qty_int = 1
        
        # 生成 SQL（使用 escape_sql 转义特殊字符）
        sql = f"""INSERT INTO equipment (
    equipment_id, equipment_name, model, brand, vin_number,
    engine_number, chassis_number, unit_name, tonnage, quantity,
    purchase_date, production_year, usage_start_date, location,
    customer, status, standby_start_date, remarks, category
) VALUES (
    '{escape_sql(equip_id)}',
    '{escape_sql(equip_name)}',
    '{escape_sql(model)}',
    '{escape_sql(brand)}',
    '{escape_sql(vin)}',
    '{escape_sql(engine_no)}',
    '{escape_sql(chassis_no)}',
    '{escape_sql(unit_name)}',
    '{escape_sql(tonnage)}',
    {qty_int},
    {'"' + purchase_date + '"' if purchase_date else 'NULL'},
    '{escape_sql(prod_year)}',
    {'"' + usage_date + '"' if usage_date else 'NULL'},
    '{escape_sql(location)}',
    '{escape_sql(customer)}',
    '{escape_sql(status)}',
    {'"' + standby_date + '"' if standby_date else 'NULL'},
    '{escape_sql(remarks)}',
    '{escape_sql(equip_name.split()[0] if equip_name else "挖机")}'
);"""
        sql_statements.append(sql)
    
    # 写入文件
    with open(output_file, 'w', encoding='utf-8') as f:
        f.write("-- 重型设备管理系统 - 设备数据导入\n")
        f.write("-- 源文件：shebei.xlsx\n")
        f.write(f"-- 生成时间：{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}\n")
        f.write("-- 总记录数：{}\n\n".format(len(sql_statements)))
        f.write("SET NAMES utf8mb4;\n")
        f.write("SET FOREIGN_KEY_CHECKS = 0;\n\n")
        f.write("DELETE FROM equipment;\n\n")
        
        for sql in sql_statements:
            f.write(sql + "\n\n")
        
        f.write("SET FOREIGN_KEY_CHECKS = 1;\n")
        f.write("\nCOMMIT;\n")
    
    return len(sql_statements)

if __name__ == '__main__':
    excel_file = '/home/admin/shebei.xlsx'
    output_sql = '/home/admin/.openclaw/workspace/heavy-equipment-system/sql/equipment_data_import.sql'
    
    print("开始解析 Excel 文件...")
    rows = parse_excel(excel_file)
    
    print("开始生成 SQL 导入语句...")
    count = generate_sql(rows, output_sql)
    
    print(f"\n✓ 完成！共生成 {count} 条设备记录的 SQL 语句")
    print(f"✓ SQL 文件已保存至：{output_sql}")
