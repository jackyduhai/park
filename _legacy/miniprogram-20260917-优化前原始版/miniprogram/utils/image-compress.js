/**
 * 图片压缩工具
 * 用于压缩上传的图片，减少上传时间和流量
 */

/**
 * 压缩图片
 * @param {string} filePath - 图片路径
 * @param {number} maxWidth - 最大宽度（默认1280）
 * @param {number} quality - 压缩质量（默认0.8）
 * @returns {Promise<string>} 压缩后的图片路径
 */
function compressImage(filePath, maxWidth = 1280, quality = 0.8) {
  return new Promise((resolve, reject) => {
    // 获取图片信息
    wx.getImageInfo({
      src: filePath,
      success: (info) => {
        const { width, height } = info;
        
        // 如果图片宽度小于maxWidth，不需要压缩
        if (width <= maxWidth) {
          console.log('[图片压缩] 图片尺寸合适，无需压缩:', width, 'x', height);
          resolve(filePath);
          return;
        }
        
        // 计算压缩后的尺寸
        const ratio = maxWidth / width;
        const targetWidth = maxWidth;
        const targetHeight = Math.floor(height * ratio);
        
        console.log('[图片压缩] 原始尺寸:', width, 'x', height, '-> 目标尺寸:', targetWidth, 'x', targetHeight);
        
        // 使用 canvas 压缩图片
        compressWithCanvas(filePath, targetWidth, targetHeight, quality)
          .then(resolve)
          .catch((err) => {
            console.error('[图片压缩] Canvas压缩失败，使用原图:', err);
            resolve(filePath); // 压缩失败返回原图
          });
      },
      fail: (err) => {
        console.error('[图片压缩] 获取图片信息失败:', err);
        resolve(filePath); // 获取失败返回原图
      }
    });
  });
}

/**
 * 使用 Canvas 压缩图片
 * @param {string} filePath - 图片路径
 * @param {number} width - 目标宽度
 * @param {number} height - 目标高度
 * @param {number} quality - 压缩质量
 * @returns {Promise<string>} 压缩后的临时文件路径
 */
function compressWithCanvas(filePath, width, height, quality) {
  return new Promise((resolve, reject) => {
    // 创建离屏 canvas
    const canvasId = 'compressCanvas' + Date.now();
    const ctx = wx.createOffscreenCanvas({
      type: '2d',
      width: width,
      height: height
    });
    
    if (!ctx) {
      // 如果离屏 canvas 不支持，使用原图
      console.warn('[图片压缩] 离屏Canvas不支持，使用原图');
      resolve(filePath);
      return;
    }
    
    const canvas = ctx.canvas;
    const image = canvas.createImage();
    
    image.onload = () => {
      // 绘制压缩后的图片
      ctx.drawImage(image, 0, 0, width, height);
      
      // 导出为临时文件
      wx.canvasToTempFilePath({
        canvas: canvas,
        fileType: 'jpg',
        quality: quality,
        success: (res) => {
          console.log('[图片压缩] 压缩成功:', res.tempFilePath);
          // 获取压缩后的大小
          wx.getFileInfo({
            filePath: res.tempFilePath,
            success: (fileInfo) => {
              console.log('[图片压缩] 压缩后大小:', (fileInfo.size / 1024).toFixed(2), 'KB');
            }
          });
          resolve(res.tempFilePath);
        },
        fail: (err) => {
          console.error('[图片压缩] 导出失败:', err);
          reject(err);
        }
      });
    };
    
    image.onerror = (err) => {
      console.error('[图片压缩] 图片加载失败:', err);
      reject(err);
    };
    
    image.src = filePath;
  });
}

/**
 * 使用微信小程序的压缩接口（备用方案）
 * @param {string} filePath - 图片路径
 * @param {number} quality - 压缩质量
 * @returns {Promise<string>}
 */
function compressImageNative(filePath, quality = 80) {
  return new Promise((resolve) => {
    if (wx.compressImage) {
      wx.compressImage({
        src: filePath,
        quality: quality,
        success: (res) => {
          console.log('[图片压缩] 原生压缩成功:', res.tempFilePath);
          resolve(res.tempFilePath);
        },
        fail: (err) => {
          console.error('[图片压缩] 原生压缩失败:', err);
          resolve(filePath);
        }
      });
    } else {
      console.log('[图片压缩] 原生压缩不支持，使用原图');
      resolve(filePath);
    }
  });
}

module.exports = {
  compressImage,
  compressImageNative
};
