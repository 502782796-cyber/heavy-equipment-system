-- 人员档案：WA/Wechat、年度费用阈值；费用类型字典新增机票/酒店住宿/劳保费；报销归档人员关联回填
ALTER TABLE personnel
  ADD COLUMN wa_wechat VARCHAR(50) NULL COMMENT 'WA/Wechat' AFTER email,
  ADD COLUMN annual_cost_threshold DECIMAL(15,2) NULL COMMENT '年度费用阈值 (Rp)' AFTER welfare_leave_used_adjust;

INSERT INTO dict_items (type_code, item_value, item_label, item_label_en, item_label_id, sort_order, enabled, is_locked, parent_value)
VALUES
  ('expense_type', '机票', '机票', 'Flight Ticket', 'Tiket Pesawat', 90, 1, 0, '人员支出'),
  ('expense_type', '酒店住宿', '酒店住宿', 'Hotel Accommodation', 'Akomodasi Hotel', 91, 1, 0, '人员支出'),
  ('expense_type', '劳保费', '劳保费', 'Labor Protection', 'Perlengkapan Kerja', 92, 1, 0, '人员支出');

-- 历史报销归档记录回填人员关联（admin 代报按 users.personnel_id；人员账号自报按 applicant_id）
UPDATE cost_records cr
  JOIN approval_requests ar ON cr.created_by = CONCAT('审批同步:', ar.request_no)
  JOIN users u ON ar.applicant_id = u.id
  SET cr.personnel_id = u.personnel_id
  WHERE cr.personnel_id IS NULL AND ar.applicant_type = 'admin' AND u.personnel_id IS NOT NULL;

UPDATE cost_records cr
  JOIN approval_requests ar ON cr.created_by = CONCAT('审批同步:', ar.request_no)
  SET cr.personnel_id = ar.applicant_id
  WHERE cr.personnel_id IS NULL AND ar.applicant_type = 'personnel';