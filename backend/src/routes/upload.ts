import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { v4 as uuidv4 } from 'uuid';
import { authenticate } from '../middleware/auth';

const router = Router();

// 确保上传目录存在
const UPLOAD_DIR = path.join(__dirname, '../../uploads');
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

// 配置 multer
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, UPLOAD_DIR);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    const name = `${uuidv4()}${ext}`;
    cb(null, name);
  }
});

const fileFilter = (req: any, file: Express.Multer.File, cb: multer.FileFilterCallback) => {
  const allowedExts = [
    '.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg',
    '.pdf',
    '.doc', '.docx',
    '.xls', '.xlsx',
    '.txt',
    '.csv',
    '.zip', '.rar',
  ];
  const ext = path.extname(file.originalname).toLowerCase();
  if (allowedExts.includes(ext)) {
    cb(null, true);
  } else {
    cb(new Error('不支持的文件类型'));
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 10 * 1024 * 1024 }
});

/**
 * 修复文件名编码：
 * 浏览器上传中文文件名时，multer 可能将 UTF-8 字节按 Latin1 解析，
 * 需要将每个字符的 charCode 当作 UTF-8 字节重新解码。
 */
function fixFilenameEncoding(name: string): string {
  try {
    // 检测是否已经是正确的 UTF-8（没有异常字符）
    if (/^[\x20-\x7E\u4e00-\u9fa5\u3000-\u303f\uff00-\uffef()（）\[\]\[\]\-_.\s]+$/.test(name)) {
      return name; // 已经是正确编码
    }
    // 将 Latin1 错误解析的字符串还原为字节，再按 UTF-8 解码
    const bytes = new Uint8Array(name.length);
    for (let i = 0; i < name.length; i++) {
      bytes[i] = name.charCodeAt(i) & 0xff;
    }
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return decoded;
  } catch {
    return name; // 转换失败，返回原始值
  }
}

// 上传单个文件
router.post('/file', authenticate, upload.single('file'), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: '未上传文件' });
    }

    const originalName = fixFilenameEncoding(req.file.originalname);

    const fileUrl = `/api/upload/${req.file.filename}`;
    res.json({
      message: '上传成功',
      url: fileUrl,
      filename: originalName,
      storageName: req.file.filename,
      size: req.file.size,
      mimetype: req.file.mimetype
    });
  } catch (error: any) {
    if (error instanceof multer.MulterError) {
      if (error.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: '文件大小不能超过 10MB' });
      }
    }
    console.error('上传错误:', error);
    res.status(500).json({ error: '上传失败' });
  }
});

// 获取文件（供预览和下载）
router.get('/:filename', (req, res) => {
  const filename = req.params.filename;
  const filePath = path.join(UPLOAD_DIR, filename);

  if (!fs.existsSync(filePath) || path.resolve(filePath).indexOf(path.resolve(UPLOAD_DIR)) !== 0) {
    return res.status(404).json({ error: '文件不存在' });
  }

  const ext = path.extname(filename).toLowerCase();
  const mimeTypes: Record<string, string> = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.pdf': 'application/pdf',
    '.doc': 'application/msword',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.xls': 'application/vnd.ms-excel',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.txt': 'text/plain',
    '.csv': 'text/csv',
    '.zip': 'application/zip',
    '.rar': 'application/x-rar-compressed',
  };

  const mimeType = mimeTypes[ext] || 'application/octet-stream';

  if (['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/svg+xml', 'application/pdf', 'text/plain', 'text/csv'].includes(mimeType)) {
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(filename)}`);
  } else {
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
  }

  res.sendFile(filePath);
});

// 文件信息
router.get('/info/:filename', (req, res) => {
  const filename = req.params.filename;
  const filePath = path.join(UPLOAD_DIR, filename);

  if (!fs.existsSync(filePath) || path.resolve(filePath).indexOf(path.resolve(UPLOAD_DIR)) !== 0) {
    return res.status(404).json({ error: '文件不存在' });
  }

  const stats = fs.statSync(filePath);
  const ext = path.extname(filename).toLowerCase();
  const mimeTypes: Record<string, string> = {
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
    '.png': 'image/png', '.gif': 'image/gif',
    '.webp': 'image/webp', '.svg': 'image/svg+xml',
    '.pdf': 'application/pdf',
    '.doc': 'application/msword',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.xls': 'application/vnd.ms-excel',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.txt': 'text/plain', '.csv': 'text/csv',
    '.zip': 'application/zip', '.rar': 'application/x-rar-compressed',
  };

  const mimeType = mimeTypes[ext] || 'application/octet-stream';
  const isImage = mimeType.startsWith('image/');
  const isPdf = mimeType === 'application/pdf';
  const isOffice = ['.doc', '.docx', '.xls', '.xlsx'].includes(ext);
  const isText = ext === '.txt' || ext === '.csv';
  const isArchive = ext === '.zip' || ext === '.rar';

  res.json({
    filename,
    mimeType,
    size: stats.size,
    isImage,
    isPdf,
    isOffice,
    isText,
    isArchive,
    previewable: isImage || isPdf || isText,
    url: `/api/upload/${filename}`
  });
});

// 删除文件
router.delete('/:filename', authenticate, (req, res) => {
  const filename = req.params.filename;
  const filePath = path.join(UPLOAD_DIR, filename);

  if (!fs.existsSync(filePath) || path.resolve(filePath).indexOf(path.resolve(UPLOAD_DIR)) !== 0) {
    return res.status(404).json({ error: '文件不存在' });
  }

  try {
    fs.unlinkSync(filePath);
    res.json({ message: '文件已删除' });
  } catch (error) {
    console.error('删除文件错误:', error);
    res.status(500).json({ error: '删除失败' });
  }
});

export default router;
