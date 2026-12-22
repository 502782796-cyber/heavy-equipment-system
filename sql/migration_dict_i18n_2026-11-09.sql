-- 字典数据多语言（中 / 英 / 印尼）
-- 1) dict_types 增加类型名称、说明的英文/印尼文
-- 2) dict_items 增加显示名的英文/印尼文
-- 3) equipment_types（设备类型字典）增加英文/印尼文
-- 4) 回填存量字典的内置译文
-- 执行：mysql -u<user> -p <db> < sql/migration_dict_i18n_2026-11-09.sql

ALTER TABLE dict_types
  ADD COLUMN type_name_en VARCHAR(50) NULL COMMENT '类型名称（英文）' AFTER type_name,
  ADD COLUMN type_name_id VARCHAR(50) NULL COMMENT '类型名称（印尼语）' AFTER type_name_en,
  ADD COLUMN description_en VARCHAR(200) NULL COMMENT '说明（英文）' AFTER description,
  ADD COLUMN description_id VARCHAR(200) NULL COMMENT '说明（印尼语）' AFTER description_en;

ALTER TABLE dict_items
  ADD COLUMN item_label_en VARCHAR(100) NULL COMMENT '显示名（英文）' AFTER item_label,
  ADD COLUMN item_label_id VARCHAR(100) NULL COMMENT '显示名（印尼语）' AFTER item_label_en;

ALTER TABLE equipment_types
  ADD COLUMN type_name_en VARCHAR(50) NULL COMMENT '类型名称（英文）' AFTER type_name,
  ADD COLUMN type_name_id VARCHAR(50) NULL COMMENT '类型名称（印尼语）' AFTER type_name_en;

-- ---------- 字典类型 ----------
UPDATE dict_types SET type_name_en = 'Equipment Status', type_name_id = 'Status Alat',
  description_en = 'Current usage and maintenance status of equipment', description_id = 'Status penggunaan dan perawatan peralatan saat ini'
WHERE type_code = 'equipment_status';
UPDATE dict_types SET type_name_en = 'Equipment Type', type_name_id = 'Jenis Alat',
  description_en = 'Equipment type records shared with equipment profiles', description_id = 'Data jenis peralatan yang dipakai bersama dengan profil peralatan'
WHERE type_code = 'equipment_type';
UPDATE dict_types SET type_name_en = 'Position', type_name_id = 'Jabatan',
  description_en = 'Personnel positions', description_id = 'Jabatan personel'
WHERE type_code = 'position';
UPDATE dict_types SET type_name_en = 'Department', type_name_id = 'Departemen',
  description_en = 'Organizational departments', description_id = 'Departemen dalam struktur organisasi'
WHERE type_code = 'department';
UPDATE dict_types SET type_name_en = 'Expense Category', type_name_id = 'Kategori Pengeluaran',
  description_en = 'Major expense categories', description_id = 'Kategori besar pengeluaran'
WHERE type_code = 'expense_category';
UPDATE dict_types SET type_name_en = 'Expense Type', type_name_id = 'Jenis Pengeluaran',
  description_en = 'Specific expense items', description_id = 'Pos biaya yang lebih spesifik'
WHERE type_code = 'expense_type';
UPDATE dict_types SET type_name_en = 'Income Category', type_name_id = 'Kategori Pemasukan',
  description_en = 'Income classification', description_id = 'Klasifikasi pemasukan'
WHERE type_code = 'income_category';
UPDATE dict_types SET type_name_en = 'Material Category', type_name_id = 'Kategori Material',
  description_en = 'Inventory material categories', description_id = 'Kategori material inventaris'
WHERE type_code = 'material_category';
UPDATE dict_types SET type_name_en = 'Unit', type_name_id = 'Satuan',
  description_en = 'Unit of measure for inventory materials', description_id = 'Satuan ukur untuk material inventaris'
WHERE type_code = 'material_unit';

-- ---------- 所属部门 ----------
UPDATE dict_items SET item_label_en = CASE item_label
    WHEN '工程部' THEN 'Engineering Dept.'
    WHEN '技术部' THEN 'Technical Dept.'
    WHEN '安全部' THEN 'Safety Dept.'
    WHEN '财务部' THEN 'Finance Dept.'
    WHEN '人事部' THEN 'HR Dept.'
    WHEN '行政部' THEN 'Administration Dept.'
    WHEN '总经办' THEN 'General Manager Office' END,
  item_label_id = CASE item_label
    WHEN '工程部' THEN 'Departemen Teknik'
    WHEN '技术部' THEN 'Departemen Teknis'
    WHEN '安全部' THEN 'Departemen Keselamatan'
    WHEN '财务部' THEN 'Departemen Keuangan'
    WHEN '人事部' THEN 'Departemen SDM'
    WHEN '行政部' THEN 'Departemen Administrasi'
    WHEN '总经办' THEN 'Kantor Direksi' END
WHERE type_code = 'department';

-- ---------- 岗位 ----------
UPDATE dict_items SET item_label_en = CASE item_label
    WHEN '项目经理' THEN 'Project Manager'
    WHEN '现场管理员' THEN 'Site Supervisor'
    WHEN '安全主管' THEN 'Safety Manager'
    WHEN '安全员' THEN 'Safety Officer'
    WHEN '技术员' THEN 'Technician'
    WHEN '高级操作员' THEN 'Senior Operator'
    WHEN '操作员' THEN 'Operator'
    WHEN '机修工' THEN 'Mechanic'
    WHEN '电工' THEN 'Electrician'
    WHEN '焊工' THEN 'Welder'
    WHEN '测量员' THEN 'Surveyor'
    WHEN '司机' THEN 'Driver'
    WHEN '财务人员' THEN 'Finance Staff'
    WHEN '会计' THEN 'Accountant'
    WHEN '人事专员' THEN 'HR Specialist'
    WHEN '行政主管' THEN 'Admin Manager'
    WHEN '行政专员' THEN 'Admin Staff'
    WHEN '前台' THEN 'Receptionist'
    WHEN '管理员' THEN 'Administrator' END,
  item_label_id = CASE item_label
    WHEN '项目经理' THEN 'Manajer Proyek'
    WHEN '现场管理员' THEN 'Pengawas Lapangan'
    WHEN '安全主管' THEN 'Manajer Keselamatan'
    WHEN '安全员' THEN 'Petugas Keselamatan'
    WHEN '技术员' THEN 'Teknisi'
    WHEN '高级操作员' THEN 'Operator Senior'
    WHEN '操作员' THEN 'Operator'
    WHEN '机修工' THEN 'Mekanik'
    WHEN '电工' THEN 'Teknisi Listrik'
    WHEN '焊工' THEN 'Tukang Las'
    WHEN '测量员' THEN 'Juru Ukur'
    WHEN '司机' THEN 'Pengemudi'
    WHEN '财务人员' THEN 'Staf Keuangan'
    WHEN '会计' THEN 'Akuntan'
    WHEN '人事专员' THEN 'Staf SDM'
    WHEN '行政主管' THEN 'Manajer Administrasi'
    WHEN '行政专员' THEN 'Staf Administrasi'
    WHEN '前台' THEN 'Resepsionis'
    WHEN '管理员' THEN 'Administrator' END
WHERE type_code = 'position';

-- ---------- 设备状态 ----------
UPDATE dict_items SET item_label_en = CASE item_label
    WHEN '闲置中' THEN 'Idle'
    WHEN '使用正常' THEN 'In Use'
    WHEN '故障维修' THEN 'Under Repair'
    WHEN '维修待件' THEN 'Awaiting Parts'
    WHEN '报废' THEN 'Scrapped' END,
  item_label_id = CASE item_label
    WHEN '闲置中' THEN 'Menganggur'
    WHEN '使用正常' THEN 'Beroperasi Normal'
    WHEN '故障维修' THEN 'Dalam Perbaikan'
    WHEN '维修待件' THEN 'Menunggu Suku Cadang'
    WHEN '报废' THEN 'Afkir' END
WHERE type_code = 'equipment_status';

-- ---------- 支出类别 ----------
UPDATE dict_items SET item_label_en = CASE item_label
    WHEN '材料支出' THEN 'Material Expense'
    WHEN '人员支出' THEN 'Personnel Expense'
    WHEN '设备车辆成本' THEN 'Equipment & Vehicle Cost'
    WHEN '其他支出' THEN 'Other Expense' END,
  item_label_id = CASE item_label
    WHEN '材料支出' THEN 'Pengeluaran Material'
    WHEN '人员支出' THEN 'Pengeluaran Personel'
    WHEN '设备车辆成本' THEN 'Biaya Peralatan & Kendaraan'
    WHEN '其他支出' THEN 'Pengeluaran Lain' END
WHERE type_code = 'expense_category';

-- ---------- 费用类型 ----------
UPDATE dict_items SET item_label_en = CASE item_label
    WHEN '配件工机具' THEN 'Spare Parts & Tools'
    WHEN '油品采购' THEN 'Fuel & Oil Purchase'
    WHEN '轮胎供应' THEN 'Tire Supply'
    WHEN '维修保养费' THEN 'Repair & Maintenance'
    WHEN '设备租赁费' THEN 'Equipment Rental'
    WHEN '设备租赁/维修保养' THEN 'Equipment Rental & Maintenance'
    WHEN '物流费' THEN 'Logistics'
    WHEN '工资&补贴' THEN 'Salary & Allowance'
    WHEN '膳食津贴' THEN 'Meal Allowance'
    WHEN '员工保险' THEN 'Employee Insurance'
    WHEN '差旅交通费' THEN 'Travel & Transport'
    WHEN '房租水电费' THEN 'Rent & Utilities'
    WHEN '签证费' THEN 'Visa Fee'
    WHEN '备用金/招待费' THEN 'Petty Cash & Entertainment'
    WHEN '招待费' THEN 'Entertainment'
    WHEN '办公用品' THEN 'Office Supplies'
    WHEN '个人预支' THEN 'Personal Advance'
    WHEN '管理费用' THEN 'Administrative Expense'
    WHEN '税费' THEN 'Taxes'
    WHEN '福利' THEN 'Welfare'
    WHEN '其他费用' THEN 'Other Expense'
    WHEN '其它费用' THEN 'Other Expense' END,
  item_label_id = CASE item_label
    WHEN '配件工机具' THEN 'Suku Cadang & Perkakas'
    WHEN '油品采购' THEN 'Pembelian BBM & Oli'
    WHEN '轮胎供应' THEN 'Pengadaan Ban'
    WHEN '维修保养费' THEN 'Biaya Perbaikan & Perawatan'
    WHEN '设备租赁费' THEN 'Biaya Sewa Peralatan'
    WHEN '设备租赁/维修保养' THEN 'Sewa & Perawatan Peralatan'
    WHEN '物流费' THEN 'Biaya Logistik'
    WHEN '工资&补贴' THEN 'Gaji & Tunjangan'
    WHEN '膳食津贴' THEN 'Tunjangan Makan'
    WHEN '员工保险' THEN 'Asuransi Karyawan'
    WHEN '差旅交通费' THEN 'Biaya Perjalanan & Transportasi'
    WHEN '房租水电费' THEN 'Sewa & Utilitas'
    WHEN '签证费' THEN 'Biaya Visa'
    WHEN '备用金/招待费' THEN 'Kas Kecil & Entertain'
    WHEN '招待费' THEN 'Biaya Entertain'
    WHEN '办公用品' THEN 'Perlengkapan Kantor'
    WHEN '个人预支' THEN 'Uang Muka Pribadi'
    WHEN '管理费用' THEN 'Biaya Administrasi'
    WHEN '税费' THEN 'Pajak'
    WHEN '福利' THEN 'Kesejahteraan'
    WHEN '其他费用' THEN 'Biaya Lain'
    WHEN '其它费用' THEN 'Biaya Lainnya' END
WHERE type_code = 'expense_type';

-- ---------- 收入类别 ----------
UPDATE dict_items SET item_label_en = CASE item_label
    WHEN '工程款' THEN 'Project Payment'
    WHEN '设备租赁收入' THEN 'Equipment Rental Income'
    WHEN '服务收入' THEN 'Service Income'
    WHEN '其他收入' THEN 'Other Income' END,
  item_label_id = CASE item_label
    WHEN '工程款' THEN 'Pembayaran Proyek'
    WHEN '设备租赁收入' THEN 'Pendapatan Sewa Peralatan'
    WHEN '服务收入' THEN 'Pendapatan Jasa'
    WHEN '其他收入' THEN 'Pendapatan Lain' END
WHERE type_code = 'income_category';

-- ---------- 物料分类 ----------
UPDATE dict_items SET item_label_en = CASE item_label
    WHEN '耗材' THEN 'Consumables'
    WHEN '零配件' THEN 'Spare Parts'
    WHEN '机油润滑油' THEN 'Oil & Lubricant'
    WHEN '工具五金' THEN 'Tools & Hardware'
    WHEN '劳保用品' THEN 'PPE Supplies'
    WHEN '其他' THEN 'Other' END,
  item_label_id = CASE item_label
    WHEN '耗材' THEN 'Bahan Habis Pakai'
    WHEN '零配件' THEN 'Suku Cadang'
    WHEN '机油润滑油' THEN 'Oli & Pelumas'
    WHEN '工具五金' THEN 'Perkakas & Hardware'
    WHEN '劳保用品' THEN 'Perlengkapan Keselamatan'
    WHEN '其他' THEN 'Lainnya' END
WHERE type_code = 'material_category';

-- ---------- 计量单位 ----------
UPDATE dict_items SET item_label_en = CASE item_label
    WHEN '个' THEN 'pcs'
    WHEN '件' THEN 'pcs'
    WHEN '套' THEN 'set'
    WHEN '台' THEN 'unit'
    WHEN '升' THEN 'L'
    WHEN '公斤' THEN 'kg'
    WHEN '米' THEN 'm'
    WHEN '卷' THEN 'roll' END,
  item_label_id = CASE item_label
    WHEN '个' THEN 'Buah'
    WHEN '件' THEN 'Buah'
    WHEN '套' THEN 'Set'
    WHEN '台' THEN 'Unit'
    WHEN '升' THEN 'Liter'
    WHEN '公斤' THEN 'Kg'
    WHEN '米' THEN 'Meter'
    WHEN '卷' THEN 'Gulung' END
WHERE type_code = 'material_unit';

-- ---------- 设备类型（equipment_types 表） ----------
UPDATE equipment_types SET type_name_en = CASE type_name
    WHEN '挖机' THEN 'Excavator'
    WHEN '自卸车' THEN 'Dump Truck'
    WHEN '装载机' THEN 'Wheel Loader'
    WHEN '汽车吊' THEN 'Truck Crane'
    WHEN '履带吊' THEN 'Crawler Crane'
    WHEN '越野吊' THEN 'Rough Terrain Crane'
    WHEN '塔式起重机' THEN 'Tower Crane'
    WHEN '随车吊' THEN 'Truck-mounted Crane'
    WHEN '泵车' THEN 'Concrete Pump Truck'
    WHEN '搅拌车' THEN 'Concrete Mixer Truck'
    WHEN '载货车' THEN 'Cargo Truck'
    WHEN '平板车' THEN 'Flatbed Truck'
    WHEN '低平板' THEN 'Lowbed Trailer'
    WHEN '洒水车' THEN 'Water Truck'
    WHEN '油罐车' THEN 'Fuel Tanker'
    WHEN '叉车' THEN 'Forklift'
    WHEN '推土机' THEN 'Bulldozer'
    WHEN '电动装载机' THEN 'Electric Wheel Loader'
    WHEN '破碎锤' THEN 'Breaker'
    WHEN '截桩器' THEN 'Pile Cutter'
    WHEN '振动锤' THEN 'Vibratory Hammer'
    WHEN '履带伸缩臂' THEN 'Crawler Telehandler'
    WHEN '拖线挖机' THEN 'Cable Excavator'
    WHEN '发电机' THEN 'Generator' END,
  type_name_id = CASE type_name
    WHEN '挖机' THEN 'Excavator'
    WHEN '自卸车' THEN 'Dump Truck'
    WHEN '装载机' THEN 'Wheel Loader'
    WHEN '汽车吊' THEN 'Truck Crane'
    WHEN '履带吊' THEN 'Crawler Crane'
    WHEN '越野吊' THEN 'Rough Terrain Crane'
    WHEN '塔式起重机' THEN 'Tower Crane'
    WHEN '随车吊' THEN 'Truck-mounted Crane'
    WHEN '泵车' THEN 'Concrete Pump Truck'
    WHEN '搅拌车' THEN 'Concrete Mixer Truck'
    WHEN '载货车' THEN 'Truk Kargo'
    WHEN '平板车' THEN 'Truk Flatbed'
    WHEN '低平板' THEN 'Lowbed Trailer'
    WHEN '洒水车' THEN 'Truk Air'
    WHEN '油罐车' THEN 'Truk Tangki BBM'
    WHEN '叉车' THEN 'Forklift'
    WHEN '推土机' THEN 'Buldoser'
    WHEN '电动装载机' THEN 'Wheel Loader Listrik'
    WHEN '破碎锤' THEN 'Breaker'
    WHEN '截桩器' THEN 'Pemotong Tiang'
    WHEN '振动锤' THEN 'Hammer Getar'
    WHEN '履带伸缩臂' THEN 'Telehandler Crawler'
    WHEN '拖线挖机' THEN 'Excavator Kabel'
    WHEN '发电机' THEN 'Genset' END
WHERE type_name_en IS NULL;
