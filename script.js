// 全局变量
let currentPage = 0;
let totalPages = 0;
let pdfFiles = [];
let contentList = null;
let currentFileName = '';

// 添加动态样式
function addDynamicStyles() {
    const style = document.createElement('style');
    style.textContent = `
        .content-box {
            position: absolute;
            border: 2px solid;
            border-radius: 4px;
            background: rgba(255, 255, 255, 0.1);
            transition: all 0.3s ease;
            z-index: 5;
        }
        
        .content-box:hover {
            transform: scale(1.02);
            box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
        }
        
        .content-box.text {
            border-color: #007bff;
        }
        
        .content-box.image {
            border-color: #28a745;
        }
        
        .content-box.table {
            border-color: #ffc107;
        }
        
        .content-box.figure {
            border-color: #dc3545;
        }
        
        .content-label {
            position: absolute;
            top: -20px;
            left: 0;
            padding: 2px 6px;
            font-size: 10px;
            color: white;
            border-radius: 3px;
            font-weight: bold;
            white-space: nowrap;
        }
        
        .media-overlay {
            transition: all 0.3s ease;
        }
        
        .media-overlay:hover {
            transform: scale(1.02);
            box-shadow: 0 4px 12px rgba(0, 123, 255, 0.3);
        }
        
        .upload-modal {
            animation: fadeIn 0.3s ease;
        }
        
        @keyframes fadeIn {
            from { opacity: 0; transform: scale(0.9); }
            to { opacity: 1; transform: scale(1); }
        }
        
        .upload-type-btn {
            transition: all 0.3s ease;
        }
        
        .upload-type-btn:hover {
            transform: translateY(-2px);
            box-shadow: 0 4px 8px rgba(0, 0, 0, 0.2);
        }
        
        .page-container {
            box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
            border-radius: 8px;
            overflow: hidden;
        }
        
        .content-overlay {
            transition: opacity 0.3s ease;
        }
        
        .context-menu {
            animation: fadeIn 0.2s ease;
        }
        
        .context-menu-item:hover {
            background-color: #f0f0f0 !important;
        }
    `;
    document.head.appendChild(style);
}

// 页面加载完成后添加样式
document.addEventListener('DOMContentLoaded', addDynamicStyles);

document.getElementById('uploadForm').addEventListener('submit', async function(event) {
    event.preventDefault();

    const pdfFile = document.getElementById('pdfFile').files[0];
    const statusDiv = document.getElementById('status');
    const timerDiv = document.getElementById('timer');
    const resultContentPre = document.getElementById('resultContent');
    const imageGallery = document.getElementById('imageGallery');

    if (!pdfFile) {
        statusDiv.textContent = '请选择一个 PDF 文件。';
        return;
    }

    // 重置状态
    currentPage = 0;
    totalPages = 0;
    pdfFiles = [];
    contentList = null;
    currentFileName = pdfFile.name.replace('.pdf', '');

    // 清理之前的分页控制
    const existingControls = document.querySelector('.pagination-controls');
    if (existingControls) {
        existingControls.remove();
    }

    statusDiv.textContent = '文件上传中...';
    timerDiv.textContent = '用时: 0.00 秒';
    resultContentPre.textContent = '';
    imageGallery.innerHTML = '';

    const formData = new FormData();
    formData.append('files', pdfFile);
    formData.append('return_images', 'true');
    formData.append('return_md', 'false');
    formData.append('return_content_list', 'true');
    formData.append('return_layout', 'true');
    formData.append('output_dir', './result');

    const startTime = performance.now();

    try {
        statusDiv.textContent = '正在解析PDF，请稍候...';
        
        const response = await fetch('http://localhost:8081/api/file_parse', {
            method: 'POST',
            body: formData
        });

        const endTime = performance.now();
        const timeTaken = ((endTime - startTime) / 1000).toFixed(2);
        timerDiv.textContent = `用时: ${timeTaken} 秒`;

        if (response.ok) {
            statusDiv.textContent = '解析完成，正在加载结果...';
            const response_json = await response.json();
            // 等待一下让文件生成
            setTimeout(() => {
                loadResultsFromFiles(response_json.uuid);
            }, 2000);
            
        } else {
            const errorText = await response.text();
            statusDiv.textContent = `解析失败: ${response.status} ${response.statusText}`;
            resultContentPre.textContent = errorText;
        }
    } catch (error) {
        const endTime = performance.now();
        const timeTaken = ((endTime - startTime) / 1000).toFixed(2);
        timerDiv.textContent = `用时: ${timeTaken} 秒`;
        statusDiv.textContent = `发生错误: ${error.message}`;
        resultContentPre.textContent = `错误详情: ${error.stack || error.toString()}`;
    }
});

// 从文件系统加载结果
async function loadResultsFromFiles(unique_dir) {
    const statusDiv = document.getElementById('status');
    const resultContentPre = document.getElementById('resultContent');
    
    try {
        
        // 尝试加载content_list.json
        const contentListResponse = await fetch(`/result/${unique_dir}/${currentFileName}/auto/${currentFileName}_content_list.json`);
        if (contentListResponse.ok) {
            contentList = await contentListResponse.json();
            console.log('Content List loaded:', contentList);
        }
        
        // 尝试加载PDF文件
        await loadPdfFile(unique_dir);
        
        if (pdfFiles.length > 0) {
            totalPages = 1; // 只有一个PDF文件
            statusDiv.textContent = `解析成功！找到布局PDF文件`;
            displayCurrentPage();
            createDownloadButtons();
            // 不需要分页控制，因为只有一个PDF文件
        } else {
            statusDiv.textContent = '未找到布局PDF文件';
        }
        
        // 显示content_list信息（移除text字段）
        if (contentList) {
            const processedContentList = removeTextFromContentList(contentList);
            resultContentPre.textContent = JSON.stringify(processedContentList, null, 2);
        }
        
    } catch (error) {
        console.error('加载结果失败:', error);
        statusDiv.textContent = '加载结果失败: ' + error.message;
    }
}

// 加载PDF文件
async function loadPdfFile(unique_dir) {
    pdfFiles = [];
    
    // 构建布局PDF文件路径
    const layoutPdfPath = `/result/${unique_dir}/${currentFileName}/auto/${currentFileName}_layout.pdf`;
    
    try {
        // 检查PDF文件是否存在
        const response = await fetch(layoutPdfPath, { method: 'HEAD' });
        if (response.ok) {
            pdfFiles.push({
                path: layoutPdfPath,
                name: `${currentFileName}_layout.pdf`
            });
            console.log(`找到布局PDF文件: ${layoutPdfPath}`);
        } else {
            console.log(`布局PDF文件不存在: ${layoutPdfPath}`);
        }
    } catch (error) {
        console.log(`检查PDF文件失败: ${error.message}`);
    }
}

// 显示当前页面
function displayCurrentPage() {
    const imageGallery = document.getElementById('imageGallery');
    imageGallery.innerHTML = '';
    
    if (currentPage < pdfFiles.length) {
        const pdfFile = pdfFiles[currentPage];
        
        // 创建页面容器
        const pageContainer = document.createElement('div');
        pageContainer.className = 'page-container';
        pageContainer.style.cssText = `
            position: relative;
            display: inline-block;
        `;
        
        // 创建PDF嵌入元素
        const pdfEmbed = document.createElement('object');
        pdfEmbed.data = pdfFile.path;
        pdfEmbed.type = 'application/pdf';
        pdfEmbed.className = 'page-pdf';
        pdfEmbed.style.cssText = `
            width: 100%;
            height: 600px;
            border: none;
            display: block;
        `;
        
        pageContainer.appendChild(pdfEmbed);
        
        // 创建覆盖层容器用于显示内容框
        const overlay = document.createElement('div');
        overlay.className = 'content-overlay';
        overlay.style.cssText = `
            position: absolute;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            pointer-events: none;
        `;
        
        pageContainer.appendChild(overlay);
        imageGallery.appendChild(pageContainer);
        
        // 等待PDF加载完成后添加内容框
        const addContentBoxesWhenReady = () => {
            // 延迟一点时间确保PDF完全渲染
            setTimeout(() => {
                // 获取PDF的实际尺寸
                const pdfRect = pdfEmbed.getBoundingClientRect();
                
                // 计算缩放比例 - 假设PDF原始尺寸
                const scaleX = pdfRect.width / 595; // A4宽度约595px
                const scaleY = pdfRect.height / 842; // A4高度约842px
                
                // 添加内容框
                addContentBoxes(overlay, pdfEmbed, currentPage, scaleX, scaleY);
            }, 1500);
        };
        
        // 尝试多种加载事件
        pdfEmbed.addEventListener('load', addContentBoxesWhenReady);
        pdfEmbed.addEventListener('error', () => {
            console.log('PDF加载失败，尝试备用方案');
            addContentBoxesWhenReady();
        });
        
        // 备用方案：直接延迟添加
        setTimeout(addContentBoxesWhenReady, 2000);
    }
}

// 添加内容框选
function addContentBoxes(overlay, pdfElement, pageIndex, scaleX = 1, scaleY = 1) {
    console.log('addContentBoxes 被调用:', { pageIndex, scaleX, scaleY, contentList });
    
    if (!contentList || !Array.isArray(contentList)) {
        console.log('没有内容列表或格式错误:', contentList);
        return;
    }
    
    // 启用指针事件
    overlay.style.pointerEvents = 'auto';
    
    // 过滤出当前页面的内容
    const pageContent = contentList.filter(item => item.page_idx === pageIndex);
    console.log('当前页面内容:', pageContent);
    
    if (pageContent.length === 0) {
        console.log('当前页面没有内容:', pageIndex);
        return;
    }
    
    // 处理每个内容项
    pageContent.forEach((item, index) => {
        const label = `${item.type} ${index + 1}`;
        createContentBox(overlay, item, item.type, label, scaleX, scaleY);
    });
}

// 创建内容框
function createContentBox(overlay, block, type, label, scaleX, scaleY) {
    console.log('createContentBox 被调用:', { block, type, label, scaleX, scaleY });
    
    if (!block.bbox || !Array.isArray(block.bbox) || block.bbox.length < 4) {
        console.log('bbox 无效:', block.bbox);
        return;
    }
    
    const [x, y, width, height] = block.bbox;
    console.log('bbox 坐标:', { x, y, width, height });
    
    const box = document.createElement('div');
    box.className = `content-box ${type}`;
    
    // 计算位置和大小
    const left = x * scaleX;
    const top = y * scaleY;
    const boxWidth = width * scaleX;
    const boxHeight = height * scaleY;
    
    console.log('计算后的位置和大小:', { left, top, boxWidth, boxHeight });
    
    box.style.left = `${left}px`;
    box.style.top = `${top}px`;
    box.style.width = `${boxWidth}px`;
    box.style.height = `${boxHeight}px`;
    
    // 确保框是可见的
    box.style.position = 'absolute';
    box.style.border = `2px solid ${getTypeColor(type)}`;
    box.style.backgroundColor = 'rgba(255, 255, 255, 0.1)';
    box.style.zIndex = '10';
    
    // 添加标签
    const labelElement = document.createElement('div');
    labelElement.className = 'content-label';
    labelElement.textContent = label;
    labelElement.style.backgroundColor = getTypeColor(type);
    box.appendChild(labelElement);
    
    // 添加右键菜单事件监听器
    box.addEventListener('contextmenu', function(event) {
        event.preventDefault();
        event.stopPropagation();
        showContextMenu(event, box, block, type, scaleX, scaleY);
    });
    
    // 添加悬停效果
    box.addEventListener('mouseenter', function() {
        box.style.cursor = 'pointer';
        box.style.opacity = '0.8';
    });
    
    box.addEventListener('mouseleave', function() {
        box.style.opacity = '1';
    });
    
    overlay.appendChild(box);
}

// 获取类型颜色
function getTypeColor(type) {
    const colors = {
        'text': '#007bff',
        'image': '#28a745',
        'table': '#ffc107',
        'figure': '#dc3545'
    };
    return colors[type] || '#6c757d';
}

// 添加分页控制
function addPaginationControls() {
    // 如果分页控制已存在，先移除
    const existingControls = document.querySelector('.pagination-controls');
    if (existingControls) {
        existingControls.remove();
    }
    
    // 创建分页控制容器
    const paginationDiv = document.createElement('div');
    paginationDiv.className = 'pagination-controls';
    
    // 上一页按钮
    const prevButton = document.createElement('button');
    prevButton.textContent = '上一页';
    prevButton.disabled = currentPage === 0;
    prevButton.onclick = () => {
        if (currentPage > 0) {
            currentPage--;
            displayCurrentPage();
            updatePaginationButtons();
        }
    };
    
    // 页码显示
    const pageInfo = document.createElement('span');
    pageInfo.textContent = `第 ${currentPage + 1} 页 / 共 ${totalPages} 页`;
    
    // 下一页按钮
    const nextButton = document.createElement('button');
    nextButton.textContent = '下一页';
    nextButton.disabled = currentPage >= totalPages - 1;
    nextButton.onclick = () => {
        if (currentPage < totalPages - 1) {
            currentPage++;
            displayCurrentPage();
            updatePaginationButtons();
        }
    };
    
    paginationDiv.appendChild(prevButton);
    paginationDiv.appendChild(pageInfo);
    paginationDiv.appendChild(nextButton);
    
    // 添加到body
    document.body.appendChild(paginationDiv);
    
    // 保存按钮引用以便更新
    window.paginationButtons = { prevButton, nextButton, pageInfo };
}

// 更新分页按钮状态
function updatePaginationButtons() {
    if (window.paginationButtons) {
        window.paginationButtons.prevButton.disabled = currentPage === 0;
        window.paginationButtons.nextButton.disabled = currentPage >= totalPages - 1;
        window.paginationButtons.pageInfo.textContent = `第 ${currentPage + 1} 页 / 共 ${totalPages} 页`;
    }
}

// 简化的图片显示函数 - 直接处理MinerU返回的数据
function displayImagesDirectly(result) {
    const imageGallery = document.getElementById('imageGallery');
    imageGallery.innerHTML = '';
    
    console.log('MinerU返回的数据:', result);
    
    // 尝试多种可能的数据结构
    let imagesFound = false;
    
    // 检查直接包含图片的情况
    if (result.images) {
        displayImageData(result.images, '直接图片数据');
        imagesFound = true;
    }
    
    // 检查results结构
    if (result.results) {
        for (const [fileName, fileResult] of Object.entries(result.results)) {
            if (fileResult.images) {
                displayImageData(fileResult.images, fileName);
                imagesFound = true;
            }
        }
    }
    
    // 检查是否有任何包含base64图片的字段
    if (!imagesFound) {
        findAndDisplayImages(result, '');
    }
    
    // 如果没有找到图片，显示提示信息
    if (imageGallery.children.length === 0) {
        const noImagesMsg = document.createElement('div');
        noImagesMsg.className = 'image-item';
        noImagesMsg.innerHTML = '<p>未找到图片数据。请检查API响应格式。</p>';
        imageGallery.appendChild(noImagesMsg);
    }
}

// 显示图片数据的通用函数
function displayImageData(images, fileName) {
    const imageGallery = document.getElementById('imageGallery');
    
    if (typeof images === 'object') {
        let pageIndex = 1;
        for (const [imageName, imageData] of Object.entries(images)) {
            if (imageData && typeof imageData === 'string' && imageData.startsWith('data:image')) {
                createImageElement(imageData, `${fileName} - 页面 ${pageIndex}`, imageGallery);
                pageIndex++;
            }
        }
    } else if (typeof images === 'string' && images.startsWith('data:image')) {
        createImageElement(images, fileName, imageGallery);
    }
}

// 创建图片元素
function createImageElement(imageData, title, container) {
    const imageItem = document.createElement('div');
    imageItem.className = 'image-item';
    
    const img = document.createElement('img');
    img.src = imageData;
    img.alt = title;
    img.loading = 'lazy';
    img.style.maxWidth = '100%';
    img.style.height = 'auto';
    
    const imageInfo = document.createElement('div');
    imageInfo.className = 'image-info';
    imageInfo.textContent = title;
    
    imageItem.appendChild(img);
    imageItem.appendChild(imageInfo);
    container.appendChild(imageItem);
}

// 递归查找并显示图片
function findAndDisplayImages(obj, path) {
    const imageGallery = document.getElementById('imageGallery');
    
    for (const [key, value] of Object.entries(obj)) {
        if (typeof value === 'string' && value.startsWith('data:image')) {
            createImageElement(value, `${path}.${key}`, imageGallery);
        } else if (typeof value === 'object' && value !== null) {
            findAndDisplayImages(value, path ? `${path}.${key}` : key);
        }
    }
}

// 创建下载按钮
function createDownloadButtons() {
    const pdfDownloadContainer = document.getElementById('pdfDownloadButton');
    const jsonDownloadContainer = document.getElementById('jsonDownloadButton');
    
    // 清空现有按钮
    pdfDownloadContainer.innerHTML = '';
    jsonDownloadContainer.innerHTML = '';
    
    if (pdfFiles.length > 0) {
        const pdfFile = pdfFiles[0];
        
        // PDF下载链接 - 放在PDF标题右侧
        const pdfLink = document.createElement('a');
        pdfLink.href = pdfFile.path;
        pdfLink.download = pdfFile.name;
        pdfLink.textContent = '下载';
        pdfLink.style.color = '#007bff';
        pdfLink.style.textDecoration = 'none';
        pdfLink.style.padding = '4px 8px';
        pdfLink.style.border = '1px solid #007bff';
        pdfLink.style.borderRadius = '4px';
        pdfLink.style.fontSize = '12px';
        pdfLink.style.fontWeight = 'bold';
        
        // JSON下载按钮 - 放在JSON标题右侧
        const jsonButton = document.createElement('button');
        jsonButton.textContent = '下载';
        jsonButton.style.background = '#28a745';
        jsonButton.style.color = 'white';
        jsonButton.style.border = 'none';
        jsonButton.style.padding = '4px 8px';
        jsonButton.style.borderRadius = '4px';
        jsonButton.style.cursor = 'pointer';
        jsonButton.style.fontSize = '12px';
        jsonButton.style.fontWeight = 'bold';
        jsonButton.onclick = () => downloadContentListJson();
        
        pdfDownloadContainer.appendChild(pdfLink);
        jsonDownloadContainer.appendChild(jsonButton);
    }
}

// 移除JSON中所有映射的"text"键值对
function removeTextFromContentList(contentList) {
    if (!contentList || !Array.isArray(contentList)) {
        return contentList;
    }
    
    return contentList.map(item => {
        const { type, bbox, page_idx, ...itemWithoutText } = item;
        return { type, bbox, page_idx };
    });
}

// 下载内容列表JSON文件
async function downloadContentListJson() {
    if (!contentList) {
        alert('没有可下载的内容列表数据');
        return;
    }
    
    try {
        // 移除所有映射中的 "text" 键值对
        const processedContentList = removeTextFromContentList(contentList);
        
        // 转换为JSON字符串
        const jsonString = JSON.stringify(processedContentList, null, 2);
        
        // 创建Blob对象
        const blob = new Blob([jsonString], { type: 'application/json' });
        
        // 创建下载链接
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${currentFileName}_content_list.json`;
        
        // 触发下载
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        
        // 清理URL对象
        URL.revokeObjectURL(url);
        
        console.log('JSON文件下载成功');
    } catch (error) {
        console.error('下载JSON文件失败:', error);
        alert('下载JSON文件失败: ' + error.message);
    }
}

// 从文本中提取图片
function displayImagesFromText(text) {
    const imageGallery = document.getElementById('imageGallery');
    imageGallery.innerHTML = '';
    
    // 查找base64图片数据
    const base64ImageRegex = /data:image\/[^;]+;base64,[A-Za-z0-9+/=]+/g;
    const matches = text.match(base64ImageRegex);
    
    if (matches && matches.length > 0) {
        matches.forEach((imageData, index) => {
            createImageElement(imageData, `图片 ${index + 1}`, imageGallery);
        });
    } else {
        const noImagesMsg = document.createElement('div');
        noImagesMsg.className = 'image-item';
        noImagesMsg.innerHTML = '<p>文本中未找到图片数据。</p>';
        imageGallery.appendChild(noImagesMsg);
    }
}

// 显示上传模态框
function showUploadModal(targetBox, block, type, scaleX, scaleY, presetType = null) {
    // 创建模态框
    const modal = document.createElement('div');
    modal.className = 'upload-modal';
    modal.style.cssText = `
        position: fixed;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        background-color: rgba(0, 0, 0, 0.5);
        display: flex;
        justify-content: center;
        align-items: center;
        z-index: 1000;
    `;
    
    // 创建模态框内容
    const modalContent = document.createElement('div');
    modalContent.style.cssText = `
        background: white;
        padding: 30px;
        border-radius: 10px;
        box-shadow: 0 4px 20px rgba(0, 0, 0, 0.3);
        max-width: 500px;
        width: 90%;
    `;
    
    // 添加标题
    const title = document.createElement('h3');
    title.textContent = '上传媒体文件';
    title.style.cssText = `
        margin: 0 0 20px 0;
        color: #333;
        text-align: center;
    `;
    
    // 添加文件类型选择
    const typeSelector = document.createElement('div');
    typeSelector.style.cssText = `
        margin-bottom: 20px;
        text-align: center;
    `;
    
    const imageBtn = document.createElement('button');
    imageBtn.textContent = '上传图片';
    imageBtn.className = 'upload-type-btn active';
    imageBtn.style.cssText = `
        margin: 0 10px;
        padding: 10px 20px;
        border: 2px solid #007bff;
        background: #007bff;
        color: white;
        border-radius: 5px;
        cursor: pointer;
    `;
    
    const videoBtn = document.createElement('button');
    videoBtn.textContent = '上传视频';
    videoBtn.className = 'upload-type-btn';
    videoBtn.style.cssText = `
        margin: 0 10px;
        padding: 10px 20px;
        border: 2px solid #007bff;
        background: white;
        color: #007bff;
        border-radius: 5px;
        cursor: pointer;
    `;
    
    typeSelector.appendChild(imageBtn);
    typeSelector.appendChild(videoBtn);
    
    // 添加文件输入
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'image/*';
    fileInput.style.cssText = `
        width: 100%;
        padding: 10px;
        margin-bottom: 20px;
        border: 2px dashed #ddd;
        border-radius: 5px;
        text-align: center;
    `;
    
    // 添加按钮容器
    const buttonContainer = document.createElement('div');
    buttonContainer.style.cssText = `
        display: flex;
        justify-content: space-between;
        gap: 10px;
    `;
    
    const cancelBtn = document.createElement('button');
    cancelBtn.textContent = '取消';
    cancelBtn.style.cssText = `
        flex: 1;
        padding: 10px;
        border: 1px solid #ddd;
        background: white;
        color: #666;
        border-radius: 5px;
        cursor: pointer;
    `;
    
    const uploadBtn = document.createElement('button');
    uploadBtn.textContent = '上传';
    uploadBtn.style.cssText = `
        flex: 1;
        padding: 10px;
        border: none;
        background: #28a745;
        color: white;
        border-radius: 5px;
        cursor: pointer;
    `;
    
    buttonContainer.appendChild(cancelBtn);
    buttonContainer.appendChild(uploadBtn);
    
    // 组装模态框
    modalContent.appendChild(title);
    modalContent.appendChild(typeSelector);
    modalContent.appendChild(fileInput);
    modalContent.appendChild(buttonContainer);
    modal.appendChild(modalContent);
    
    // 添加到页面
    document.body.appendChild(modal);
    
    // 事件处理
    let currentType = presetType || 'image';
    
    // 根据预设类型设置初始状态
    if (presetType === 'video') {
        fileInput.accept = 'video/*';
        videoBtn.style.background = '#007bff';
        videoBtn.style.color = 'white';
        imageBtn.style.background = 'white';
        imageBtn.style.color = '#007bff';
    } else {
        fileInput.accept = 'image/*';
        imageBtn.style.background = '#007bff';
        imageBtn.style.color = 'white';
        videoBtn.style.background = 'white';
        videoBtn.style.color = '#007bff';
    }
    
    imageBtn.addEventListener('click', function() {
        currentType = 'image';
        fileInput.accept = 'image/*';
        imageBtn.style.background = '#007bff';
        imageBtn.style.color = 'white';
        videoBtn.style.background = 'white';
        videoBtn.style.color = '#007bff';
    });
    
    videoBtn.addEventListener('click', function() {
        currentType = 'video';
        fileInput.accept = 'video/*';
        videoBtn.style.background = '#007bff';
        videoBtn.style.color = 'white';
        imageBtn.style.background = 'white';
        imageBtn.style.color = '#007bff';
    });
    
    cancelBtn.addEventListener('click', function() {
        document.body.removeChild(modal);
    });
    
    uploadBtn.addEventListener('click', function() {
        if (fileInput.files.length > 0) {
            const file = fileInput.files[0];
            handleFileUpload(file, targetBox, block, type, scaleX, scaleY, currentType);
            document.body.removeChild(modal);
        } else {
            alert('请选择一个文件');
        }
    });
    
    // 点击模态框背景关闭
    modal.addEventListener('click', function(e) {
        if (e.target === modal) {
            document.body.removeChild(modal);
        }
    });
}

// 处理文件上传
function handleFileUpload(file, targetBox, block, type, scaleX, scaleY, fileType) {
    const reader = new FileReader();
    
    reader.onload = function(e) {
        const fileData = e.target.result;
        
        if (fileType === 'image') {
            createImageOverlay(targetBox, fileData, block, scaleX, scaleY);
        } else if (fileType === 'video') {
            createVideoOverlay(targetBox, fileData, block, scaleX, scaleY);
        }
    };
    
    reader.readAsDataURL(file);
}

// 创建图片覆盖
function createImageOverlay(targetBox, imageData, block, scaleX, scaleY) {
    const [x, y, width, height] = block.bbox;
    
    const overlay = document.createElement('div');
    overlay.className = 'media-overlay image-overlay';
    overlay.style.cssText = `
        position: absolute;
        left: ${x * scaleX}px;
        top: ${y * scaleY}px;
        width: ${width * scaleX}px;
        height: ${height * scaleY}px;
        z-index: 10;
        border: 2px solid #007bff;
        border-radius: 5px;
        overflow: hidden;
    `;
    
    const img = document.createElement('img');
    img.src = imageData;
    img.style.cssText = `
        width: 100%;
        height: 100%;
        object-fit: cover;
    `;
    
    // 添加删除按钮
    const deleteBtn = document.createElement('button');
    deleteBtn.innerHTML = '×';
    deleteBtn.style.cssText = `
        position: absolute;
        top: 5px;
        right: 5px;
        width: 25px;
        height: 25px;
        border: none;
        background: rgba(255, 0, 0, 0.8);
        color: white;
        border-radius: 50%;
        cursor: pointer;
        font-size: 16px;
        font-weight: bold;
        display: flex;
        align-items: center;
        justify-content: center;
    `;
    
    deleteBtn.addEventListener('click', function(e) {
        e.stopPropagation();
        overlay.remove();
    });
    
    overlay.appendChild(img);
    overlay.appendChild(deleteBtn);
    
    // 找到目标框的父容器并添加覆盖层
    const container = targetBox.parentElement;
    container.appendChild(overlay);
}

// 创建视频覆盖
function createVideoOverlay(targetBox, videoData, block, scaleX, scaleY) {
    const [x, y, width, height] = block.bbox;
    
    const overlay = document.createElement('div');
    overlay.className = 'media-overlay video-overlay';
    overlay.style.cssText = `
        position: absolute;
        left: ${x * scaleX}px;
        top: ${y * scaleY}px;
        width: ${width * scaleX}px;
        height: ${height * scaleY}px;
        z-index: 10;
        border: 2px solid #007bff;
        border-radius: 5px;
        overflow: hidden;
    `;
    
    const video = document.createElement('video');
    video.src = videoData;
    video.controls = true;
    video.style.cssText = `
        width: 100%;
        height: 100%;
        object-fit: cover;
    `;
    
    // 添加控制按钮容器
    const controlsContainer = document.createElement('div');
    controlsContainer.style.cssText = `
        position: absolute;
        top: 5px;
        right: 5px;
        display: flex;
        gap: 5px;
    `;
    
    // 播放/暂停按钮
    const playPauseBtn = document.createElement('button');
    playPauseBtn.innerHTML = '⏸️';
    playPauseBtn.style.cssText = `
        width: 30px;
        height: 30px;
        border: none;
        background: rgba(0, 0, 0, 0.7);
        color: white;
        border-radius: 5px;
        cursor: pointer;
        font-size: 12px;
    `;
    
    // 关闭按钮
    const closeBtn = document.createElement('button');
    closeBtn.innerHTML = '×';
    closeBtn.style.cssText = `
        width: 30px;
        height: 30px;
        border: none;
        background: rgba(255, 0, 0, 0.8);
        color: white;
        border-radius: 5px;
        cursor: pointer;
        font-size: 16px;
        font-weight: bold;
    `;
    
    // 播放/暂停事件
    playPauseBtn.addEventListener('click', function(e) {
        e.stopPropagation();
        if (video.paused) {
            video.play();
            playPauseBtn.innerHTML = '⏸️';
        } else {
            video.pause();
            playPauseBtn.innerHTML = '▶️';
        }
    });
    
    // 关闭事件
    closeBtn.addEventListener('click', function(e) {
        e.stopPropagation();
        overlay.remove();
    });
    
    controlsContainer.appendChild(playPauseBtn);
    controlsContainer.appendChild(closeBtn);
    
    overlay.appendChild(video);
    overlay.appendChild(controlsContainer);
    
    // 找到目标框的父容器并添加覆盖层
    const container = targetBox.parentElement;
    container.appendChild(overlay);
}

// 显示右键菜单
function showContextMenu(event, targetBox, block, type, scaleX, scaleY) {
    // 移除已存在的右键菜单
    const existingMenu = document.querySelector('.context-menu');
    if (existingMenu) {
        existingMenu.remove();
    }
    
    // 创建右键菜单
    const contextMenu = document.createElement('div');
    contextMenu.className = 'context-menu';
    contextMenu.style.cssText = `
        position: fixed;
        top: ${event.clientY}px;
        left: ${event.clientX}px;
        background: white;
        border: 1px solid #ddd;
        border-radius: 6px;
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
        z-index: 1001;
        min-width: 150px;
        padding: 5px 0;
    `;
    
    // 添加上传图片选项
    const uploadImageItem = document.createElement('div');
    uploadImageItem.className = 'context-menu-item';
    uploadImageItem.innerHTML = '📷 上传图片';
    uploadImageItem.style.cssText = `
        padding: 8px 16px;
        cursor: pointer;
        transition: background-color 0.2s;
        display: flex;
        align-items: center;
        gap: 8px;
    `;
    
    // 添加上传视频选项
    const uploadVideoItem = document.createElement('div');
    uploadVideoItem.className = 'context-menu-item';
    uploadVideoItem.innerHTML = '🎥 上传视频';
    uploadVideoItem.style.cssText = `
        padding: 8px 16px;
        cursor: pointer;
        transition: background-color 0.2s;
        display: flex;
        align-items: center;
        gap: 8px;
    `;
    
    // 添加分隔线
    const separator = document.createElement('div');
    separator.style.cssText = `
        height: 1px;
        background: #eee;
        margin: 5px 0;
    `;
    
    // 添加关闭选项
    const closeItem = document.createElement('div');
    closeItem.className = 'context-menu-item';
    closeItem.innerHTML = '❌ 关闭菜单';
    closeItem.style.cssText = `
        padding: 8px 16px;
        cursor: pointer;
        transition: background-color 0.2s;
        display: flex;
        align-items: center;
        gap: 8px;
    `;
    
    // 组装菜单
    contextMenu.appendChild(uploadImageItem);
    contextMenu.appendChild(uploadVideoItem);
    contextMenu.appendChild(separator);
    contextMenu.appendChild(closeItem);
    
    // 添加到页面
    document.body.appendChild(contextMenu);
    
    // 添加悬停效果
    const menuItems = contextMenu.querySelectorAll('.context-menu-item');
    menuItems.forEach(item => {
        item.addEventListener('mouseenter', function() {
            this.style.backgroundColor = '#f0f0f0';
        });
        item.addEventListener('mouseleave', function() {
            this.style.backgroundColor = 'transparent';
        });
    });
    
    // 事件处理
    uploadImageItem.addEventListener('click', function() {
        contextMenu.remove();
        showUploadModal(targetBox, block, type, scaleX, scaleY, 'image');
    });
    
    uploadVideoItem.addEventListener('click', function() {
        contextMenu.remove();
        showUploadModal(targetBox, block, type, scaleX, scaleY, 'video');
    });
    
    closeItem.addEventListener('click', function() {
        contextMenu.remove();
    });
    
    // 点击其他地方关闭菜单
    const closeMenu = function(e) {
        if (!contextMenu.contains(e.target)) {
            contextMenu.remove();
            document.removeEventListener('click', closeMenu);
        }
    };
    
    // 延迟添加点击事件，避免立即关闭
    setTimeout(() => {
        document.addEventListener('click', closeMenu);
    }, 100);
}
