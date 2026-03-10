/**
 * Frame Detector App
 * 
 * Interactive web application for detecting rectangular frames in images.
 * Handles UI interactions, file upload, canvas rendering, and results display.
 */

(function () {
    'use strict';

    // ==============================
    // Constants
    // ==============================
    const BOX_COLORS = [
        '#ef4444', '#22c55e', '#3b82f6', '#f59e0b',
        '#a855f7', '#ec4899', '#06b6d4', '#84cc16',
        '#f97316', '#14b8a6', '#8b5cf6', '#e11d48'
    ];

    // ==============================
    // DOM Elements
    // ==============================
    const dom = {
        // Sections
        uploadSection: document.getElementById('uploadSection'),
        processingSection: document.getElementById('processingSection'),
        
        // Upload
        dropZone: document.getElementById('dropZone'),
        fileInput: document.getElementById('fileInput'),
        
        // Controls
        detectionMode: document.getElementById('detectionMode'),
        threshold: document.getElementById('threshold'),
        thresholdValue: document.getElementById('thresholdValue'),
        minArea: document.getElementById('minArea'),
        minAreaValue: document.getElementById('minAreaValue'),
        mergeDistance: document.getElementById('mergeDistance'),
        mergeDistanceValue: document.getElementById('mergeDistanceValue'),
        padding: document.getElementById('padding'),
        paddingValue: document.getElementById('paddingValue'),
        
        // Buttons
        btnDetect: document.getElementById('btnDetect'),
        btnNewImage: document.getElementById('btnNewImage'),
        btnExportJSON: document.getElementById('btnExportJSON'),
        btnExportCSV: document.getElementById('btnExportCSV'),
        
        // Canvas
        resultCanvas: document.getElementById('resultCanvas'),
        originalCanvas: document.getElementById('originalCanvas'),
        binaryCanvas: document.getElementById('binaryCanvas'),
        canvasWrapper: document.getElementById('canvasWrapper'),
        canvasOverlay: document.getElementById('canvasOverlay'),
        
        // Info
        imageSize: document.getElementById('imageSize'),
        detectedCount: document.getElementById('detectedCount'),
        
        // Results
        resultsBody: document.getElementById('resultsBody'),
        
        // Background
        particles: document.getElementById('particles')
    };

    // ==============================
    // State
    // ==============================
    let state = {
        image: null,
        detectionResult: null,
        activeTab: 'result'
    };

    const detector = new FrameDetector();

    // ==============================
    // Initialization
    // ==============================
    function init() {
        createParticles();
        bindEvents();
    }

    // ==============================
    // Background Particles
    // ==============================
    function createParticles() {
        const count = 30;
        for (let i = 0; i < count; i++) {
            const particle = document.createElement('div');
            particle.className = 'particle';
            particle.style.left = Math.random() * 100 + '%';
            particle.style.animationDuration = (8 + Math.random() * 15) + 's';
            particle.style.animationDelay = (Math.random() * 10) + 's';
            particle.style.width = (1 + Math.random() * 3) + 'px';
            particle.style.height = particle.style.width;
            particle.style.opacity = 0.2 + Math.random() * 0.4;
            dom.particles.appendChild(particle);
        }
    }

    // ==============================
    // Event Binding
    // ==============================
    function bindEvents() {
        // File upload
        dom.dropZone.addEventListener('click', () => dom.fileInput.click());
        dom.fileInput.addEventListener('change', handleFileSelect);
        
        // Drag and drop
        dom.dropZone.addEventListener('dragover', handleDragOver);
        dom.dropZone.addEventListener('dragleave', handleDragLeave);
        dom.dropZone.addEventListener('drop', handleDrop);
        
        // Prevent default drag behavior on document
        document.addEventListener('dragover', e => e.preventDefault());
        document.addEventListener('drop', e => e.preventDefault());
        
        // Controls
        dom.threshold.addEventListener('input', updateControlValues);
        dom.minArea.addEventListener('input', updateControlValues);
        dom.mergeDistance.addEventListener('input', updateControlValues);
        dom.padding.addEventListener('input', updateControlValues);
        
        // Buttons
        dom.btnDetect.addEventListener('click', runDetection);
        dom.btnNewImage.addEventListener('click', resetToUpload);
        dom.btnExportJSON.addEventListener('click', exportJSON);
        dom.btnExportCSV.addEventListener('click', exportCSV);
        
        // Tabs
        document.querySelectorAll('.tab-btn').forEach(btn => {
            btn.addEventListener('click', () => switchTab(btn.dataset.tab));
        });
    }

    // ==============================
    // File Handling
    // ==============================
    function handleDragOver(e) {
        e.preventDefault();
        dom.dropZone.classList.add('drag-over');
    }

    function handleDragLeave(e) {
        e.preventDefault();
        dom.dropZone.classList.remove('drag-over');
    }

    function handleDrop(e) {
        e.preventDefault();
        dom.dropZone.classList.remove('drag-over');
        
        const files = e.dataTransfer.files;
        if (files.length > 0 && files[0].type.startsWith('image/')) {
            loadImage(files[0]);
        }
    }

    function handleFileSelect(e) {
        const file = e.target.files[0];
        if (file && file.type.startsWith('image/')) {
            loadImage(file);
        }
    }

    function loadImage(file) {
        const reader = new FileReader();
        reader.onload = function (e) {
            const img = new Image();
            img.onload = function () {
                state.image = img;
                state.detectionResult = null;
                showProcessingSection();
                drawOriginalImage();
                // Auto-run detection
                runDetection();
            };
            img.src = e.target.result;
        };
        reader.readAsDataURL(file);
    }

    // ==============================
    // UI State Management
    // ==============================
    function showProcessingSection() {
        dom.uploadSection.classList.add('hidden');
        dom.processingSection.classList.remove('hidden');
    }

    function resetToUpload() {
        dom.uploadSection.classList.remove('hidden');
        dom.processingSection.classList.add('hidden');
        state.image = null;
        state.detectionResult = null;
        dom.fileInput.value = '';
        clearResults();
    }

    function updateControlValues() {
        dom.thresholdValue.textContent = dom.threshold.value;
        dom.minAreaValue.textContent = dom.minArea.value;
        dom.mergeDistanceValue.textContent = dom.mergeDistance.value;
        dom.paddingValue.textContent = dom.padding.value;
    }

    // ==============================
    // Canvas Drawing
    // ==============================
    function drawOriginalImage() {
        if (!state.image) return;
        
        const img = state.image;
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        
        // Original canvas
        dom.originalCanvas.width = w;
        dom.originalCanvas.height = h;
        const origCtx = dom.originalCanvas.getContext('2d');
        origCtx.drawImage(img, 0, 0);
        
        // Result canvas (initially just the image)
        dom.resultCanvas.width = w;
        dom.resultCanvas.height = h;
        const resCtx = dom.resultCanvas.getContext('2d');
        resCtx.drawImage(img, 0, 0);
        
        // Update info
        dom.imageSize.textContent = `${w} × ${h} px`;
    }

    function drawDetectionResults(result) {
        const { boxes, binaryImageData, imageWidth, imageHeight } = result;
        
        // Draw binary canvas
        dom.binaryCanvas.width = imageWidth;
        dom.binaryCanvas.height = imageHeight;
        const binCtx = dom.binaryCanvas.getContext('2d');
        binCtx.putImageData(binaryImageData, 0, 0);
        
        // Draw result canvas with bounding boxes
        dom.resultCanvas.width = imageWidth;
        dom.resultCanvas.height = imageHeight;
        const resCtx = dom.resultCanvas.getContext('2d');
        resCtx.drawImage(state.image, 0, 0);
        
        // Draw boxes
        const lineWidth = Math.max(2, Math.min(4, imageWidth / 200));
        const fontSize = Math.max(12, Math.min(24, imageWidth / 30));
        
        boxes.forEach((box, i) => {
            const color = BOX_COLORS[i % BOX_COLORS.length];
            
            // Draw rectangle
            resCtx.strokeStyle = color;
            resCtx.lineWidth = lineWidth;
            resCtx.setLineDash([]);
            resCtx.strokeRect(box.x, box.y, box.width, box.height);
            
            // Draw corner accents
            const cornerLen = Math.min(20, box.width / 4, box.height / 4);
            resCtx.lineWidth = lineWidth * 1.5;
            
            // Top-left corner
            resCtx.beginPath();
            resCtx.moveTo(box.x, box.y + cornerLen);
            resCtx.lineTo(box.x, box.y);
            resCtx.lineTo(box.x + cornerLen, box.y);
            resCtx.stroke();
            
            // Top-right corner
            resCtx.beginPath();
            resCtx.moveTo(box.x + box.width - cornerLen, box.y);
            resCtx.lineTo(box.x + box.width, box.y);
            resCtx.lineTo(box.x + box.width, box.y + cornerLen);
            resCtx.stroke();
            
            // Bottom-left corner
            resCtx.beginPath();
            resCtx.moveTo(box.x, box.y + box.height - cornerLen);
            resCtx.lineTo(box.x, box.y + box.height);
            resCtx.lineTo(box.x + cornerLen, box.y + box.height);
            resCtx.stroke();
            
            // Bottom-right corner
            resCtx.beginPath();
            resCtx.moveTo(box.x + box.width - cornerLen, box.y + box.height);
            resCtx.lineTo(box.x + box.width, box.y + box.height);
            resCtx.lineTo(box.x + box.width, box.y + box.height - cornerLen);
            resCtx.stroke();
            
            // Draw label background
            const label = `#${i + 1}`;
            resCtx.font = `bold ${fontSize}px Inter, sans-serif`;
            const metrics = resCtx.measureText(label);
            const labelPadX = 8;
            const labelPadY = 4;
            const labelW = metrics.width + labelPadX * 2;
            const labelH = fontSize + labelPadY * 2;
            
            resCtx.fillStyle = color;
            resCtx.globalAlpha = 0.9;
            
            // Rounded label background
            const lx = box.x;
            const ly = box.y - labelH - 2;
            const lyAdjusted = ly < 0 ? box.y + 2 : ly;
            
            roundRect(resCtx, lx, lyAdjusted, labelW, labelH, 4);
            resCtx.fill();
            
            resCtx.globalAlpha = 1;
            resCtx.fillStyle = '#ffffff';
            resCtx.textBaseline = 'top';
            resCtx.fillText(label, lx + labelPadX, lyAdjusted + labelPadY);
            
            // Semi-transparent fill
            resCtx.fillStyle = color;
            resCtx.globalAlpha = 0.06;
            resCtx.fillRect(box.x, box.y, box.width, box.height);
            resCtx.globalAlpha = 1;
        });
        
        // Update info
        dom.detectedCount.textContent = `${boxes.length} khung phát hiện`;
    }

    function roundRect(ctx, x, y, w, h, r) {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.lineTo(x + w - r, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + r);
        ctx.lineTo(x + w, y + h - r);
        ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
        ctx.lineTo(x + r, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - r);
        ctx.lineTo(x, y + r);
        ctx.quadraticCurveTo(x, y, x + r, y);
        ctx.closePath();
    }

    // ==============================
    // Tab Switching
    // ==============================
    function switchTab(tabName) {
        state.activeTab = tabName;
        
        // Update tab buttons
        document.querySelectorAll('.tab-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.tab === tabName);
        });
        
        // Show/hide canvases
        dom.resultCanvas.classList.toggle('hidden', tabName !== 'result');
        dom.originalCanvas.classList.toggle('hidden', tabName !== 'original');
        dom.binaryCanvas.classList.toggle('hidden', tabName !== 'binary');
    }

    // ==============================
    // Detection
    // ==============================
    function runDetection() {
        if (!state.image) return;
        
        // Show loading
        dom.canvasOverlay.classList.remove('hidden');
        dom.btnDetect.classList.add('processing');
        dom.btnDetect.innerHTML = `
            <div class="spinner" style="width:18px;height:18px;border-width:2px;"></div>
            Đang xử lý...
        `;
        
        // Use requestAnimationFrame to allow UI to update before heavy processing
        requestAnimationFrame(() => {
            setTimeout(() => {
                try {
                    const params = {
                        threshold: parseInt(dom.threshold.value),
                        minAreaPercent: parseFloat(dom.minArea.value),
                        mergeDistance: parseInt(dom.mergeDistance.value),
                        padding: parseInt(dom.padding.value),
                        mode: dom.detectionMode.value
                    };
                    
                    const result = detector.detect(state.image, params);
                    state.detectionResult = result;
                    
                    // Draw results
                    drawDetectionResults(result);
                    
                    // Update table
                    updateResultsTable(result.boxes);
                    
                    // Switch to result tab
                    switchTab('result');
                } catch (err) {
                    console.error('Detection error:', err);
                    dom.detectedCount.textContent = 'Lỗi xử lý';
                } finally {
                    // Hide loading
                    dom.canvasOverlay.classList.add('hidden');
                    dom.btnDetect.classList.remove('processing');
                    dom.btnDetect.innerHTML = `
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <circle cx="11" cy="11" r="8"/>
                            <path d="M21 21l-4.35-4.35"/>
                        </svg>
                        Phát hiện khung
                    `;
                }
            }, 50); // Small delay to ensure overlay is rendered
        });
    }

    // ==============================
    // Results Table
    // ==============================
    function updateResultsTable(boxes) {
        if (boxes.length === 0) {
            dom.resultsBody.innerHTML = `
                <tr class="empty-row">
                    <td colspan="6">Không phát hiện được khung nào. Thử điều chỉnh tham số.</td>
                </tr>
            `;
            return;
        }
        
        dom.resultsBody.innerHTML = boxes.map((box, i) => {
            const color = BOX_COLORS[i % BOX_COLORS.length];
            const area = box.width * box.height;
            return `
                <tr class="row-highlight" style="animation-delay: ${i * 0.05}s">
                    <td>
                        <span class="row-index" style="background: ${color}">${i + 1}</span>
                    </td>
                    <td>${box.x}</td>
                    <td>${box.y}</td>
                    <td>${box.width}</td>
                    <td>${box.height}</td>
                    <td>${area.toLocaleString()}</td>
                </tr>
            `;
        }).join('');
    }

    function clearResults() {
        dom.resultsBody.innerHTML = `
            <tr class="empty-row">
                <td colspan="6">Chưa có dữ liệu. Nhấn "Phát hiện khung" để bắt đầu.</td>
            </tr>
        `;
        dom.detectedCount.textContent = '-- khung';
        dom.imageSize.textContent = '--';
    }

    // ==============================
    // Export Functions
    // ==============================
    function exportJSON() {
        if (!state.detectionResult) return;
        
        const data = {
            imageWidth: state.detectionResult.imageWidth,
            imageHeight: state.detectionResult.imageHeight,
            detectedFrames: state.detectionResult.boxes.map((box, i) => ({
                id: i + 1,
                x: box.x,
                y: box.y,
                width: box.width,
                height: box.height,
                area: box.width * box.height
            })),
            parameters: {
                threshold: parseInt(dom.threshold.value),
                minAreaPercent: parseFloat(dom.minArea.value),
                mergeDistance: parseInt(dom.mergeDistance.value),
                padding: parseInt(dom.padding.value)
            },
            exportedAt: new Date().toISOString()
        };
        
        downloadFile(
            JSON.stringify(data, null, 2),
            'frame-detection-result.json',
            'application/json'
        );
    }

    function exportCSV() {
        if (!state.detectionResult) return;
        
        const header = 'ID,X,Y,Width,Height,Area\n';
        const rows = state.detectionResult.boxes.map((box, i) => 
            `${i + 1},${box.x},${box.y},${box.width},${box.height},${box.width * box.height}`
        ).join('\n');
        
        downloadFile(header + rows, 'frame-detection-result.csv', 'text/csv');
    }

    function downloadFile(content, filename, mimeType) {
        const blob = new Blob([content], { type: mimeType });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    // ==============================
    // Start
    // ==============================
    init();
})();
