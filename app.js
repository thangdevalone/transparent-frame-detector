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
        fileInputSingle: document.getElementById('fileInputSingle'),
        btnUploadFolder: document.getElementById('btnUploadFolder'),
        btnUploadSingle: document.getElementById('btnUploadSingle'),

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
        btnCopyConfig: document.getElementById('btnCopyConfig'),
        btnPasteConfig: document.getElementById('btnPasteConfig'),
        btnExportAllConfigs: document.getElementById('btnExportAllConfigs'),
        btnCopyAllConfigs: document.getElementById('btnCopyAllConfigs'),

        // Import modal
        importConfigModal: document.getElementById('importConfigModal'),
        importConfigTextarea: document.getElementById('importConfigTextarea'),
        btnApplyImport: document.getElementById('btnApplyImport'),
        btnCancelImport: document.getElementById('btnCancelImport'),
        btnCloseImportModal: document.getElementById('btnCloseImportModal'),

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
        batchResultsPanel: document.getElementById('batchResultsPanel'),
        batchResultsList: document.getElementById('batchResultsList'),

        // Edit Panel
        frameEditPanel: document.getElementById('frameEditPanel'),
        editPanelTitle: document.getElementById('editPanelTitle'),
        editX: document.getElementById('editX'),
        editY: document.getElementById('editY'),
        editW: document.getElementById('editW'),
        editH: document.getElementById('editH'),
        editAngle: document.getElementById('editAngle'),
        btnEditDone: document.getElementById('btnEditDone'),
        btnEditDelete: document.getElementById('btnEditDelete'),
        btnEditAdd: document.getElementById('btnEditAdd'),
        btnEditAddText: document.getElementById('btnEditAddText'),

        // Text editing
        editTextContent: document.getElementById('editTextContent'),
        editFontFamily: document.getElementById('editFontFamily'),
        editFontSize: document.getElementById('editFontSize'),
        editTextColor: document.getElementById('editTextColor'),
        colorHexDisplay: document.getElementById('colorHexDisplay'),
        btnBold: document.getElementById('btnBold'),
        btnItalic: document.getElementById('btnItalic'),
        btnAlignLeft: document.getElementById('btnAlignLeft'),
        btnAlignCenter: document.getElementById('btnAlignCenter'),
        btnAlignRight: document.getElementById('btnAlignRight'),
        textConfigSection: document.getElementById('textConfigSection'),

        // Background
        particles: document.getElementById('particles')
    };

    // ==============================
    // State
    // ==============================
    let state = {
        image: null,
        detectionResult: null,
        activeTab: 'result',
        batchMode: false,
        batchResults: [], // Array of {filename, image, result, config}
        isProcessing: false, // Prevent duplicate processing
        viewingBatchItem: false, // Track if viewing a single item from batch
        selectedFrameIndex: -1 // Currently selected frame for editing (-1 = none)
    };

    // Canvas interaction state for drag operations
    let canvasInteraction = {
        mode: 'idle', // 'idle', 'move', 'resize-tl', 'resize-tr', 'resize-bl', 'resize-br', 'rotate'
        startX: 0,
        startY: 0,
        origBox: null,
        frameIndex: -1
    };

    // Zoom & Pan state
    let zoom = {
        scale: 1,
        panX: 0,
        panY: 0,
        isPanning: false,
        panStartX: 0,
        panStartY: 0,
        panOriginX: 0,
        panOriginY: 0,
        MIN_SCALE: 0.5,
        MAX_SCALE: 10,
        spaceHeld: false // Track if Space key is being held for panning
    };

    const detector = new FrameDetector();

    // ==============================
    // Initialization
    // ==============================
    function init() {
        createParticles();
        bindEvents();

        // Listen for resetZoom custom event from button
        document.addEventListener('resetZoom', resetZoom);

        // Keyboard shortcuts
        document.addEventListener('keydown', function (e) {
            // Ctrl+0 to reset zoom
            if (e.ctrlKey && e.key === '0') {
                e.preventDefault();
                resetZoom();
            }

            // Space key for panning mode
            if (e.code === 'Space' && !e.repeat) {
                // Don't activate if user is typing in an input/textarea
                const tag = document.activeElement?.tagName;
                if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

                e.preventDefault();
                zoom.spaceHeld = true;
                dom.canvasWrapper.classList.add('space-pan-mode');
                // Lock page scroll while panning
                document.documentElement.style.overflow = 'hidden';
                document.body.style.overflow = 'hidden';
            }
        });

        document.addEventListener('keyup', function (e) {
            if (e.code === 'Space') {
                zoom.spaceHeld = false;
                if (!zoom.isPanning) {
                    dom.canvasWrapper.classList.remove('space-pan-mode');
                    // Restore page scroll
                    document.documentElement.style.overflow = '';
                    document.body.style.overflow = '';
                }
            }
        });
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
        // File upload buttons - riêng biệt, không nằm trong drop zone
        dom.btnUploadFolder.addEventListener('click', function (e) {
            e.preventDefault();
            dom.fileInput.click();
        });

        dom.btnUploadSingle.addEventListener('click', function (e) {
            e.preventDefault();
            dom.fileInputSingle.click();
        });

        dom.fileInput.addEventListener('change', handleFolderSelect);
        dom.fileInputSingle.addEventListener('change', handleFileSelect);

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
        dom.btnNewImage.addEventListener('click', handleNewImageClick);
        dom.btnExportJSON.addEventListener('click', exportJSON);
        dom.btnExportCSV.addEventListener('click', exportCSV);
        dom.btnCopyConfig.addEventListener('click', copyCurrentConfig);
        dom.btnPasteConfig.addEventListener('click', openImportModal);
        dom.btnExportAllConfigs.addEventListener('click', exportAllConfigs);
        dom.btnCopyAllConfigs.addEventListener('click', copyAllConfigs);

        // Import modal
        dom.btnApplyImport.addEventListener('click', applyImportConfig);
        dom.btnCancelImport.addEventListener('click', closeImportModal);
        dom.btnCloseImportModal.addEventListener('click', closeImportModal);
        dom.importConfigModal.addEventListener('click', function(e) {
            if (e.target === this) closeImportModal();
        });

        // Edit panel
        dom.btnEditDone.addEventListener('click', deselectFrame);
        dom.btnEditDelete.addEventListener('click', deleteSelectedFrame);
        dom.btnEditAdd.addEventListener('click', addNewFrame);
        dom.btnEditAddText.addEventListener('click', addNewTextFrame);

        // Edit inputs — live update on change
        const editInputs = [dom.editX, dom.editY, dom.editW, dom.editH, dom.editAngle];
        editInputs.forEach(input => {
            input.addEventListener('input', applyEditValues);
        });

        // Text edit inputs — live update
        const textInputs = [dom.editTextContent, dom.editFontFamily, dom.editFontSize, dom.editTextColor];
        textInputs.forEach(input => {
            input.addEventListener('input', applyTextValues);
        });
        dom.editFontFamily.addEventListener('change', applyTextValues);

        // Color hex display sync
        dom.editTextColor.addEventListener('input', function() {
            dom.colorHexDisplay.textContent = this.value;
        });

        // Bold / Italic toggles
        dom.btnBold.addEventListener('click', function() {
            this.classList.toggle('active');
            applyTextValues();
        });
        dom.btnItalic.addEventListener('click', function() {
            this.classList.toggle('active');
            applyTextValues();
        });

        // Horizontal alignment buttons
        [dom.btnAlignLeft, dom.btnAlignCenter, dom.btnAlignRight].forEach(btn => {
            btn.addEventListener('click', function() {
                dom.btnAlignLeft.classList.remove('active');
                dom.btnAlignCenter.classList.remove('active');
                dom.btnAlignRight.classList.remove('active');
                this.classList.add('active');
                applyTextValues();
            });
        });

        // Canvas drag interactions
        dom.resultCanvas.addEventListener('mousedown', onCanvasMouseDown);
        document.addEventListener('mousemove', onCanvasMouseMove);
        document.addEventListener('mouseup', onCanvasMouseUp);

        // Zoom with Ctrl + mouse wheel
        dom.canvasWrapper.addEventListener('wheel', onCanvasWheel, { passive: false });

        // Pan with middle mouse button or when zoomed
        dom.canvasWrapper.addEventListener('mousedown', onPanMouseDown);
        document.addEventListener('mousemove', onPanMouseMove);
        document.addEventListener('mouseup', onPanMouseUp);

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

        const items = e.dataTransfer.items;
        const files = [];

        if (items) {
            for (let i = 0; i < items.length; i++) {
                const item = items[i];
                if (item.kind === 'file') {
                    const file = item.getAsFile();
                    if (file && file.type.startsWith('image/')) {
                        files.push(file);
                    }
                }
            }
        }

        if (files.length > 1) {
            loadMultipleImages(files);
        } else if (files.length === 1) {
            loadImage(files[0]);
        }
    }

    function handleFolderSelect(e) {
        const files = Array.from(e.target.files).filter(f => f.type.startsWith('image/'));
        e.target.value = ''; // Reset input để có thể chọn lại cùng folder

        if (files.length > 0) {
            loadMultipleImages(files);
        }
    }

    function handleFileSelect(e) {
        const file = e.target.files[0];
        e.target.value = ''; // Reset input để có thể chọn lại cùng file

        if (file && file.type.startsWith('image/')) {
            loadImage(file);
        }
    }

    function loadImage(file) {
        if (state.isProcessing) return;

        state.isProcessing = true;
        state.batchMode = false;
        state.viewingBatchItem = false;
        resetZoom();
        const reader = new FileReader();
        reader.onload = function (e) {
            const img = new Image();
            img.onload = function () {
                state.image = img;
                state.detectionResult = null;
                state.batchResults = [];
                showProcessingSection(false);
                drawOriginalImage();
                runDetection();
                updateNewImageButton();
                state.isProcessing = false;
            };
            img.onerror = function () {
                state.isProcessing = false;
            };
            img.src = e.target.result;
        };
        reader.onerror = function () {
            state.isProcessing = false;
        };
        reader.readAsDataURL(file);
    }

    function loadMultipleImages(files) {
        if (state.isProcessing) return;

        state.isProcessing = true;
        state.batchMode = true;
        state.batchResults = [];
        state.viewingBatchItem = false;
        showProcessingSection(true);

        dom.canvasOverlay.classList.remove('hidden');
        dom.btnDetect.innerHTML = `
            <div class="spinner" style="width:18px;height:18px;border-width:2px;"></div>
            Đang xử lý ${files.length} ảnh...
        `;

        let processed = 0;
        files.forEach((file, index) => {
            const reader = new FileReader();
            reader.onload = function (e) {
                const img = new Image();
                img.onload = function () {
                    const params = {
                        threshold: parseInt(dom.threshold.value),
                        minAreaPercent: parseFloat(dom.minArea.value),
                        mergeDistance: parseInt(dom.mergeDistance.value),
                        padding: parseInt(dom.padding.value),
                        mode: dom.detectionMode.value
                    };

                    const result = detector.detect(img, params);
                    const config = generateConfig(result.boxes);

                    state.batchResults.push({
                        filename: file.name,
                        image: img,
                        result: result,
                        config: config
                    });

                    processed++;
                    dom.btnDetect.innerHTML = `
                        <div class="spinner" style="width:18px;height:18px;border-width:2px;"></div>
                        Đang xử lý ${processed}/${files.length} ảnh...
                    `;

                    if (processed === files.length) {
                        finishBatchProcessing();
                    }
                };
                img.onerror = function () {
                    processed++;
                    if (processed === files.length) {
                        finishBatchProcessing();
                    }
                };
                img.src = e.target.result;
            };
            reader.onerror = function () {
                processed++;
                if (processed === files.length) {
                    finishBatchProcessing();
                }
            };
            reader.readAsDataURL(file);
        });
    }

    function finishBatchProcessing() {
        state.isProcessing = false;
        dom.canvasOverlay.classList.add('hidden');
        dom.btnDetect.innerHTML = `
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="11" cy="11" r="8"/>
                <path d="M21 21l-4.35-4.35"/>
            </svg>
            Phát hiện khung
        `;

        updateNewImageButton();
        displayBatchResults();
    }

    // ==============================
    // UI State Management
    // ==============================
    function handleNewImageClick() {
        // If viewing a batch item, go back to batch list
        if (state.viewingBatchItem && state.batchResults.length > 0) {
            returnToBatchList();
        } else {
            // Otherwise, reset to upload
            resetToUpload();
        }
    }

    function returnToBatchList() {
        state.viewingBatchItem = false;

        // Hide single result panel, show batch panel
        document.getElementById('resultsPanel').classList.add('hidden');
        dom.batchResultsPanel.classList.remove('hidden');

        // Update button text
        updateNewImageButton();

        showNotification('📋 Quay lại danh sách batch');
    }

    function updateNewImageButton() {
        const btnText = state.viewingBatchItem && state.batchResults.length > 0
            ? '⬅️ Quay lại danh sách'
            : 'Ảnh mới';

        dom.btnNewImage.innerHTML = `
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                ${state.viewingBatchItem && state.batchResults.length > 0
                ? '<path d="M19 12H5M12 19l-7-7 7-7"/>'
                : '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>'}
            </svg>
            ${btnText}
        `;
    }

    function showProcessingSection(batchMode = false) {
        dom.uploadSection.classList.add('hidden');
        dom.processingSection.classList.remove('hidden');

        if (batchMode) {
            dom.batchResultsPanel.classList.remove('hidden');
            document.getElementById('resultsPanel').classList.add('hidden');
        } else {
            dom.batchResultsPanel.classList.add('hidden');
            document.getElementById('resultsPanel').classList.remove('hidden');
        }
    }

    function resetToUpload() {
        dom.uploadSection.classList.remove('hidden');
        dom.processingSection.classList.add('hidden');
        state.image = null;
        state.detectionResult = null;
        state.batchMode = false;
        state.batchResults = [];
        state.isProcessing = false;
        state.viewingBatchItem = false;
        dom.fileInput.value = '';
        dom.fileInputSingle.value = '';
        clearResults();
        updateNewImageButton();
        resetZoom();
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

    /**
     * Draw a checkerboard pattern to indicate transparent areas
     * (like Photoshop's transparency grid)
     */
    function drawCheckerboard(ctx, width, height, cellSize) {
        cellSize = cellSize || Math.max(6, Math.round(Math.min(width, height) / 80));
        for (let y = 0; y < height; y += cellSize) {
            for (let x = 0; x < width; x += cellSize) {
                const isEven = ((Math.floor(x / cellSize) + Math.floor(y / cellSize)) % 2 === 0);
                ctx.fillStyle = isEven ? '#cbcbcb' : '#ffffff';
                ctx.fillRect(x, y, cellSize, cellSize);
            }
        }
    }

    function drawOriginalImage() {
        if (!state.image) return;

        const img = state.image;
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;

        // Original canvas
        dom.originalCanvas.width = w;
        dom.originalCanvas.height = h;
        const origCtx = dom.originalCanvas.getContext('2d');
        drawCheckerboard(origCtx, w, h);
        origCtx.drawImage(img, 0, 0);

        // Result canvas (initially just the image)
        dom.resultCanvas.width = w;
        dom.resultCanvas.height = h;
        const resCtx = dom.resultCanvas.getContext('2d');
        drawCheckerboard(resCtx, w, h);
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
        drawCheckerboard(resCtx, imageWidth, imageHeight);
        resCtx.drawImage(state.image, 0, 0);

        // Draw boxes
        const lineWidth = Math.max(2, Math.min(4, imageWidth / 200));
        const fontSize = Math.max(12, Math.min(24, imageWidth / 30));

        boxes.forEach((box, i) => {
            const color = BOX_COLORS[i % BOX_COLORS.length];
            resCtx.strokeStyle = color;
            resCtx.lineWidth = lineWidth;
            resCtx.setLineDash(box.frameType === 'text' ? [8, 4] : []);

            if (box.rotatedRect) {
                // === ROTATED RECTANGLE ===
                const rr = box.rotatedRect;
                const hw = rr.width / 2;
                const hh = rr.height / 2;
                const cornerLen = Math.min(20, rr.width / 4, rr.height / 4);

                resCtx.save();
                resCtx.translate(rr.cx, rr.cy);
                resCtx.rotate(rr.angle);

                // Draw main rectangle
                resCtx.strokeRect(-hw, -hh, rr.width, rr.height);

                // Draw corner accents
                resCtx.lineWidth = lineWidth * 1.5;

                // Top-left
                resCtx.beginPath();
                resCtx.moveTo(-hw, -hh + cornerLen);
                resCtx.lineTo(-hw, -hh);
                resCtx.lineTo(-hw + cornerLen, -hh);
                resCtx.stroke();
                // Top-right
                resCtx.beginPath();
                resCtx.moveTo(hw - cornerLen, -hh);
                resCtx.lineTo(hw, -hh);
                resCtx.lineTo(hw, -hh + cornerLen);
                resCtx.stroke();
                // Bottom-left
                resCtx.beginPath();
                resCtx.moveTo(-hw, hh - cornerLen);
                resCtx.lineTo(-hw, hh);
                resCtx.lineTo(-hw + cornerLen, hh);
                resCtx.stroke();
                // Bottom-right
                resCtx.beginPath();
                resCtx.moveTo(hw - cornerLen, hh);
                resCtx.lineTo(hw, hh);
                resCtx.lineTo(hw, hh - cornerLen);
                resCtx.stroke();

                // Semi-transparent fill (rotated)
                resCtx.fillStyle = color;
                resCtx.globalAlpha = 0.06;
                resCtx.fillRect(-hw, -hh, rr.width, rr.height);
                resCtx.globalAlpha = 1;

                resCtx.restore();

                // Draw label at the rotated top-left corner (un-rotated text for readability)
                const cosA = Math.cos(rr.angle);
                const sinA = Math.sin(rr.angle);
                const labelX = rr.cx + (-hw * cosA - (-hh) * sinA);
                const labelY = rr.cy + (-hw * sinA + (-hh) * cosA);

                const label = box.frameType === 'text' ? `T${i + 1}` : `#${i + 1}`;
                resCtx.font = `bold ${fontSize}px Inter, sans-serif`;
                const metrics = resCtx.measureText(label);
                const labelPadX = 8;
                const labelPadY = 4;
                const labelW = metrics.width + labelPadX * 2;
                const labelH = fontSize + labelPadY * 2;

                resCtx.fillStyle = color;
                resCtx.globalAlpha = 0.9;
                const lyAdj = labelY - labelH - 2 < 0 ? labelY + 2 : labelY - labelH - 2;
                roundRect(resCtx, labelX, lyAdj, labelW, labelH, 4);
                resCtx.fill();
                resCtx.globalAlpha = 1;
                resCtx.fillStyle = '#ffffff';
                resCtx.textBaseline = 'top';
                resCtx.fillText(label, labelX + labelPadX, lyAdj + labelPadY);

            } else {
                // === AXIS-ALIGNED RECTANGLE ===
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
                const label = box.frameType === 'text' ? `T${i + 1}` : `#${i + 1}`;
                resCtx.font = `bold ${fontSize}px Inter, sans-serif`;
                const metrics = resCtx.measureText(label);
                const labelPadX = 8;
                const labelPadY = 4;
                const labelW = metrics.width + labelPadX * 2;
                const labelH = fontSize + labelPadY * 2;

                resCtx.fillStyle = color;
                resCtx.globalAlpha = 0.9;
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
            }
        });

        // Draw text inside each box
        boxes.forEach((box, i) => {
            const txt = box.text;
            if (!txt || !txt.content) return;

            resCtx.save();

            const fontWeight = txt.bold ? 'bold' : 'normal';
            const fontStyle = txt.italic ? 'italic' : 'normal';
            const fontSize = txt.fontSize || 24;
            const fontFamily = txt.fontFamily || 'Arial';
            resCtx.font = `${fontStyle} ${fontWeight} ${fontSize}px ${fontFamily}, sans-serif`;
            resCtx.fillStyle = txt.color || '#000000';
            resCtx.globalAlpha = 1;

            let bx, by, bw, bh, angle = 0;
            if (box.rotatedRect) {
                const rr = box.rotatedRect;
                bx = rr.cx - rr.width / 2;
                by = rr.cy - rr.height / 2;
                bw = rr.width;
                bh = rr.height;
                angle = rr.angle;

                resCtx.translate(rr.cx, rr.cy);
                resCtx.rotate(angle);
                resCtx.beginPath();
                resCtx.rect(-bw / 2, -bh / 2, bw, bh);
                resCtx.clip();
            } else {
                bx = box.x;
                by = box.y;
                bw = box.width;
                bh = box.height;

                resCtx.beginPath();
                resCtx.rect(bx, by, bw, bh);
                resCtx.clip();
            }

            // Calculate text position
            const padding = 8;
            const align = txt.align || 'left';

            let tx, ty;

            if (box.rotatedRect) {
                // In rotated coordinate space (origin at center)
                if (align === 'left') {
                    resCtx.textAlign = 'left';
                    tx = -bw / 2 + padding;
                } else if (align === 'right') {
                    resCtx.textAlign = 'right';
                    tx = bw / 2 - padding;
                } else {
                    resCtx.textAlign = 'center';
                    tx = 0;
                }
                resCtx.textBaseline = 'middle';
                ty = 0;
            } else {
                if (align === 'left') {
                    resCtx.textAlign = 'left';
                    tx = bx + padding;
                } else if (align === 'right') {
                    resCtx.textAlign = 'right';
                    tx = bx + bw - padding;
                } else {
                    resCtx.textAlign = 'center';
                    tx = bx + bw / 2;
                }
                resCtx.textBaseline = 'middle';
                ty = by + bh / 2;
            }

            // Word-wrap text
            const maxWidth = bw - padding * 2;
            const words = txt.content.split(' ');
            const lines = [];
            let currentLine = '';
            for (const word of words) {
                const testLine = currentLine ? currentLine + ' ' + word : word;
                if (resCtx.measureText(testLine).width > maxWidth && currentLine) {
                    lines.push(currentLine);
                    currentLine = word;
                } else {
                    currentLine = testLine;
                }
            }
            if (currentLine) lines.push(currentLine);

            const lineHeight = fontSize * 1.3;
            const totalTextHeight = lines.length * lineHeight;

            // Adjust starting Y for multi-line (always middle)
            let startY;
            if (box.rotatedRect) {
                startY = -totalTextHeight / 2 + lineHeight / 2;
            } else {
                startY = by + bh / 2 - totalTextHeight / 2 + lineHeight / 2;
            }

            resCtx.textBaseline = 'middle';
            lines.forEach((line, li) => {
                resCtx.fillText(line, tx, startY + li * lineHeight);
            });

            resCtx.restore();
        });

        // Draw selection highlight with interactive handles
        if (state.selectedFrameIndex >= 0 && state.selectedFrameIndex < boxes.length) {
            const selBox = boxes[state.selectedFrameIndex];
            const selColor = BOX_COLORS[state.selectedFrameIndex % BOX_COLORS.length];
            const hlWidth = lineWidth * 2;
            const handleR = Math.max(6, Math.min(10, imageWidth / 120));

            resCtx.setLineDash([8, 6]);

            const drawHandle = (x, y) => {
                resCtx.beginPath();
                resCtx.arc(x, y, handleR, 0, Math.PI * 2);
                resCtx.fillStyle = selColor;
                resCtx.fill();
                resCtx.strokeStyle = '#fff';
                resCtx.lineWidth = 2;
                resCtx.setLineDash([]);
                resCtx.stroke();
                resCtx.setLineDash([8, 6]);
            };

            if (selBox.rotatedRect) {
                const rr = selBox.rotatedRect;
                const hw = rr.width / 2;
                const hh = rr.height / 2;

                resCtx.save();
                resCtx.translate(rr.cx, rr.cy);
                resCtx.rotate(rr.angle);

                // Dashed border
                resCtx.strokeStyle = 'rgba(255,255,255,0.5)';
                resCtx.lineWidth = hlWidth + 2;
                resCtx.strokeRect(-hw, -hh, rr.width, rr.height);
                resCtx.strokeStyle = selColor;
                resCtx.lineWidth = hlWidth;
                resCtx.strokeRect(-hw, -hh, rr.width, rr.height);

                // Corner handles
                resCtx.setLineDash([]);
                drawHandle(-hw, -hh);
                drawHandle(hw, -hh);
                drawHandle(-hw, hh);
                drawHandle(hw, hh);

                // Rotation handle (above top center)
                const rotHandleY = -hh - 30;
                resCtx.beginPath();
                resCtx.moveTo(0, -hh);
                resCtx.lineTo(0, rotHandleY);
                resCtx.strokeStyle = selColor;
                resCtx.lineWidth = 2;
                resCtx.stroke();

                resCtx.beginPath();
                resCtx.arc(0, rotHandleY, handleR, 0, Math.PI * 2);
                resCtx.fillStyle = '#a855f7';
                resCtx.fill();
                resCtx.strokeStyle = '#fff';
                resCtx.lineWidth = 2;
                resCtx.stroke();

                // Rotation icon (↻)
                resCtx.fillStyle = '#fff';
                resCtx.font = `bold ${handleR}px sans-serif`;
                resCtx.textAlign = 'center';
                resCtx.textBaseline = 'middle';
                resCtx.fillText('↻', 0, rotHandleY);

                resCtx.restore();
            } else {
                const x1 = selBox.x, y1 = selBox.y;
                const x2 = selBox.x + selBox.width, y2 = selBox.y + selBox.height;

                // Dashed border
                resCtx.strokeStyle = 'rgba(255,255,255,0.5)';
                resCtx.lineWidth = hlWidth + 2;
                resCtx.strokeRect(x1, y1, selBox.width, selBox.height);
                resCtx.strokeStyle = selColor;
                resCtx.lineWidth = hlWidth;
                resCtx.strokeRect(x1, y1, selBox.width, selBox.height);

                // Corner handles
                resCtx.setLineDash([]);
                drawHandle(x1, y1);
                drawHandle(x2, y1);
                drawHandle(x1, y2);
                drawHandle(x2, y2);

                // Rotation handle
                const rotY = y1 - 30;
                const midX = (x1 + x2) / 2;
                resCtx.beginPath();
                resCtx.moveTo(midX, y1);
                resCtx.lineTo(midX, rotY);
                resCtx.strokeStyle = selColor;
                resCtx.lineWidth = 2;
                resCtx.stroke();

                resCtx.beginPath();
                resCtx.arc(midX, rotY, handleR, 0, Math.PI * 2);
                resCtx.fillStyle = '#a855f7';
                resCtx.fill();
                resCtx.strokeStyle = '#fff';
                resCtx.lineWidth = 2;
                resCtx.stroke();

                resCtx.fillStyle = '#fff';
                resCtx.font = `bold ${handleR}px sans-serif`;
                resCtx.textAlign = 'center';
                resCtx.textBaseline = 'middle';
                resCtx.fillText('↻', midX, rotY);
            }

            resCtx.setLineDash([]);
        }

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
    // Batch Result Thumbnail
    // ==============================
    function createThumbnailWithBoxes(image, boxes, maxSize = 300) {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');

        const scale = Math.min(maxSize / image.width, maxSize / image.height);
        canvas.width = image.width * scale;
        canvas.height = image.height * scale;

        // Draw checkerboard + image
        drawCheckerboard(ctx, canvas.width, canvas.height, Math.max(4, Math.round(Math.min(canvas.width, canvas.height) / 40)));
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

        // Draw boxes
        boxes.forEach((box, i) => {
            const color = BOX_COLORS[i % BOX_COLORS.length];
            const scaledBox = {
                x: box.x * scale,
                y: box.y * scale,
                width: box.width * scale,
                height: box.height * scale
            };

            ctx.strokeStyle = color;
            ctx.lineWidth = 2;
            ctx.strokeRect(scaledBox.x, scaledBox.y, scaledBox.width, scaledBox.height);

            // Label
            const label = `#${i + 1}`;
            ctx.font = 'bold 10px Inter, sans-serif';
            ctx.fillStyle = color;
            ctx.globalAlpha = 0.9;
            const labelW = ctx.measureText(label).width + 8;
            roundRect(ctx, scaledBox.x, scaledBox.y - 16, labelW, 14, 3);
            ctx.fill();
            ctx.globalAlpha = 1;
            ctx.fillStyle = '#fff';
            ctx.textBaseline = 'top';
            ctx.fillText(label, scaledBox.x + 4, scaledBox.y - 14);
        });

        return canvas.toDataURL();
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
                    <td colspan="7">Không phát hiện được khung nào. Thử điều chỉnh tham số.</td>
                </tr>
            `;
            return;
        }

        dom.resultsBody.innerHTML = boxes.map((box, i) => {
            const color = BOX_COLORS[i % BOX_COLORS.length];
            const angleDeg = box.rotatedRect ? (box.rotatedRect.angle * 180 / Math.PI).toFixed(1) + '°' : '0°';
            const isSelected = state.selectedFrameIndex === i;
            return `
                <tr class="row-highlight${isSelected ? ' selected-row' : ''}" style="animation-delay: ${i * 0.05}s" data-frame-index="${i}">
                    <td>
                        <span class="row-index" style="background: ${color}">${i + 1}</span>${box.frameType === 'text' ? ' <span style="font-size:0.7rem" title="Text frame">🔤</span>' : ''}
                    </td>
                    <td>${Math.round(box.rotatedRect ? box.rotatedRect.cx - box.rotatedRect.width / 2 : box.x)}</td>
                    <td>${Math.round(box.rotatedRect ? box.rotatedRect.cy - box.rotatedRect.height / 2 : box.y)}</td>
                    <td>${Math.round(box.rotatedRect ? box.rotatedRect.width : box.width)}</td>
                    <td>${Math.round(box.rotatedRect ? box.rotatedRect.height : box.height)}</td>
                    <td>${angleDeg}</td>
                    <td><button class="btn-edit-row" data-index="${i}">✏️</button></td>
                </tr>
            `;
        }).join('');

        // Bind row click events
        dom.resultsBody.querySelectorAll('tr[data-frame-index]').forEach(row => {
            row.addEventListener('click', function (e) {
                // Don't trigger if clicking the edit button itself
                if (e.target.classList.contains('btn-edit-row')) return;
                const idx = parseInt(this.dataset.frameIndex);
                selectFrame(idx);
            });
        });

        // Bind edit button click
        dom.resultsBody.querySelectorAll('.btn-edit-row').forEach(btn => {
            btn.addEventListener('click', function () {
                const idx = parseInt(this.dataset.index);
                selectFrame(idx);
            });
        });
    }

    function clearResults() {
        dom.resultsBody.innerHTML = `
            <tr class="empty-row">
                <td colspan="7">Chưa có dữ liệu. Nhấn "Phát hiện khung" để bắt đầu.</td>
            </tr>
        `;
        dom.detectedCount.textContent = '-- khung';
        dom.imageSize.textContent = '--';
        deselectFrame();
    }

    // ==============================
    // Frame Editing
    // ==============================
    function selectFrame(index) {
        if (!state.detectionResult || index < 0 || index >= state.detectionResult.boxes.length) return;

        state.selectedFrameIndex = index;
        const box = state.detectionResult.boxes[index];

        // Update edit panel title
        dom.editPanelTitle.textContent = `✏️ Chỉnh khung #${index + 1}`;

        // Fill edit inputs
        if (box.rotatedRect) {
            dom.editX.value = Math.round(box.rotatedRect.cx - box.rotatedRect.width / 2);
            dom.editY.value = Math.round(box.rotatedRect.cy - box.rotatedRect.height / 2);
            dom.editW.value = Math.round(box.rotatedRect.width);
            dom.editH.value = Math.round(box.rotatedRect.height);
            dom.editAngle.value = parseFloat((box.rotatedRect.angle * 180 / Math.PI).toFixed(1));
        } else {
            dom.editX.value = Math.round(box.x);
            dom.editY.value = Math.round(box.y);
            dom.editW.value = Math.round(box.width);
            dom.editH.value = Math.round(box.height);
            dom.editAngle.value = 0;
        }

        // Fill text editing fields & show/hide text config
        if (box.frameType === 'text') {
            dom.textConfigSection.classList.remove('hidden');
            populateTextPanel(box);
        } else {
            dom.textConfigSection.classList.add('hidden');
        }

        // Show edit panel
        dom.frameEditPanel.classList.remove('hidden');

        // Highlight selected row
        dom.resultsBody.querySelectorAll('tr').forEach(row => row.classList.remove('selected-row'));
        const selectedRow = dom.resultsBody.querySelector(`tr[data-frame-index="${index}"]`);
        if (selectedRow) selectedRow.classList.add('selected-row');

        // Redraw canvas with selection highlight
        drawDetectionResults(state.detectionResult);

        // Switch to result tab to see changes
        switchTab('result');
    }

    function deselectFrame() {
        state.selectedFrameIndex = -1;
        dom.frameEditPanel.classList.add('hidden');

        // Remove row highlights
        dom.resultsBody.querySelectorAll('tr').forEach(row => row.classList.remove('selected-row'));

        // Redraw without highlight
        if (state.detectionResult) {
            drawDetectionResults(state.detectionResult);
        }
    }

    function applyEditValues() {
        if (state.selectedFrameIndex < 0 || !state.detectionResult) return;

        const box = state.detectionResult.boxes[state.selectedFrameIndex];
        const x = parseInt(dom.editX.value) || 0;
        const y = parseInt(dom.editY.value) || 0;
        const w = Math.max(1, parseInt(dom.editW.value) || 1);
        const h = Math.max(1, parseInt(dom.editH.value) || 1);
        const angleDeg = parseFloat(dom.editAngle.value) || 0;
        const angleRad = angleDeg * Math.PI / 180;

        if (Math.abs(angleDeg) > 0.5) {
            // Use rotated rect
            box.rotatedRect = {
                cx: x + w / 2,
                cy: y + h / 2,
                width: w,
                height: h,
                angle: angleRad
            };
            // Also update AABB to encompass rotated rect
            const cosA = Math.abs(Math.cos(angleRad));
            const sinA = Math.abs(Math.sin(angleRad));
            const aabbW = Math.ceil(w * cosA + h * sinA);
            const aabbH = Math.ceil(w * sinA + h * cosA);
            box.x = Math.round(box.rotatedRect.cx - aabbW / 2);
            box.y = Math.round(box.rotatedRect.cy - aabbH / 2);
            box.width = aabbW;
            box.height = aabbH;
        } else {
            // Axis-aligned
            delete box.rotatedRect;
            box.x = x;
            box.y = y;
            box.width = w;
            box.height = h;
        }

        // Redraw
        drawDetectionResults(state.detectionResult);
        updateResultsTable(state.detectionResult.boxes);
    }

    function applyTextValues() {
        if (state.selectedFrameIndex < 0 || !state.detectionResult) return;

        const box = state.detectionResult.boxes[state.selectedFrameIndex];
        if (!box.text) box.text = {};

        box.text.content = dom.editTextContent.value;
        box.text.fontFamily = dom.editFontFamily.value;
        box.text.fontSize = Math.max(8, parseInt(dom.editFontSize.value) || 24);
        box.text.color = dom.editTextColor.value;
        box.text.bold = dom.btnBold.classList.contains('active');
        box.text.italic = dom.btnItalic.classList.contains('active');

        // Get horizontal alignment from active button
        if (dom.btnAlignRight.classList.contains('active')) box.text.align = 'right';
        else if (dom.btnAlignCenter.classList.contains('active')) box.text.align = 'center';
        else box.text.align = 'left';

        box.text.vAlign = 'middle';

        // Redraw
        drawDetectionResults(state.detectionResult);
    }

    function populateTextPanel(box) {
        const txt = box.text || {};
        dom.editTextContent.value = txt.content || '';
        dom.editFontFamily.value = txt.fontFamily || 'Arial';
        dom.editFontSize.value = txt.fontSize || 24;
        dom.editTextColor.value = txt.color || '#000000';
        dom.colorHexDisplay.textContent = txt.color || '#000000';

        // Bold / Italic
        dom.btnBold.classList.toggle('active', !!txt.bold);
        dom.btnItalic.classList.toggle('active', !!txt.italic);

        // Horizontal alignment
        dom.btnAlignLeft.classList.toggle('active', (txt.align || 'left') === 'left');
        dom.btnAlignCenter.classList.toggle('active', txt.align === 'center');
        dom.btnAlignRight.classList.toggle('active', txt.align === 'right');
    }

    function deleteSelectedFrame() {
        if (state.selectedFrameIndex < 0 || !state.detectionResult) return;

        const idx = state.selectedFrameIndex;
        state.detectionResult.boxes.splice(idx, 1);
        deselectFrame();
        drawDetectionResults(state.detectionResult);
        updateResultsTable(state.detectionResult.boxes);
        dom.detectedCount.textContent = `${state.detectionResult.boxes.length} khung phát hiện`;
        showNotification(`🗑️ Đã xóa khung #${idx + 1}`);
    }

    function addNewFrame() {
        if (!state.detectionResult) return;

        const imgW = state.detectionResult.imageWidth;
        const imgH = state.detectionResult.imageHeight;
        const newBox = {
            x: Math.round(imgW * 0.2),
            y: Math.round(imgH * 0.2),
            width: Math.round(imgW * 0.6),
            height: Math.round(imgH * 0.4),
            pixelCount: 0
        };

        state.detectionResult.boxes.push(newBox);
        drawDetectionResults(state.detectionResult);
        updateResultsTable(state.detectionResult.boxes);
        dom.detectedCount.textContent = `${state.detectionResult.boxes.length} khung phát hiện`;

        // Select the newly added frame
        selectFrame(state.detectionResult.boxes.length - 1);
        showNotification('➕ Đã thêm khung mới — chỉnh vị trí bên dưới');
    }

    function addNewTextFrame() {
        if (!state.detectionResult) return;

        const imgW = state.detectionResult.imageWidth;
        const imgH = state.detectionResult.imageHeight;
        const newBox = {
            x: Math.round(imgW * 0.1),
            y: Math.round(imgH * 0.1),
            width: Math.round(imgW * 0.8),
            height: Math.round(imgH * 0.15),
            pixelCount: 0,
            frameType: 'text',
            text: {
                content: 'Text here',
                fontFamily: 'Playlist Script',
                fontSize: Math.round(Math.min(imgW, imgH) * 0.06),
                color: '#000000',
                bold: false,
                italic: false,
                align: 'center',
                vAlign: 'middle'
            }
        };

        state.detectionResult.boxes.push(newBox);
        drawDetectionResults(state.detectionResult);
        updateResultsTable(state.detectionResult.boxes);
        dom.detectedCount.textContent = `${state.detectionResult.boxes.length} khung phát hiện`;

        selectFrame(state.detectionResult.boxes.length - 1);
        showNotification('🔤 Đã thêm khung text — chỉnh nội dung bên dưới');
    }

    // ==============================
    // Import Config
    // ==============================
    function openImportModal() {
        dom.importConfigModal.classList.remove('hidden');
        dom.importConfigTextarea.value = '';
        dom.importConfigTextarea.focus();
    }

    function closeImportModal() {
        dom.importConfigModal.classList.add('hidden');
        dom.importConfigTextarea.value = '';
    }

    function applyImportConfig() {
        const raw = dom.importConfigTextarea.value.trim();
        if (!raw) {
            showNotification('❌ Vui lòng dán config JSON');
            return;
        }

        try {
            const parsed = JSON.parse(raw);

            // Support both { configs: { placeholders: [...] } } and { name: ..., configs: ... }
            let placeholders;
            if (parsed.configs && parsed.configs.placeholders) {
                placeholders = parsed.configs.placeholders;
            } else if (parsed.placeholders) {
                placeholders = parsed.placeholders;
            } else {
                throw new Error('Config không hợp lệ: thiếu configs.placeholders');
            }

            if (!Array.isArray(placeholders) || placeholders.length === 0) {
                throw new Error('Placeholders rỗng hoặc không hợp lệ');
            }

            // Ensure we have a detection result to add to
            if (!state.detectionResult) {
                // Create a minimal detection result if none exists
                if (!state.image) {
                    showNotification('❌ Vui lòng tải ảnh trước khi import config');
                    return;
                }
                const w = state.image.naturalWidth || state.image.width;
                const h = state.image.naturalHeight || state.image.height;
                state.detectionResult = {
                    boxes: [],
                    binaryImageData: new ImageData(w, h),
                    imageWidth: w,
                    imageHeight: h,
                    detectedMode: 'import'
                };
            }

            // Replace all boxes with imported ones
            const boxes = placeholders.map(p => {
                const angleDeg = p.angle || 0;
                const angleRad = angleDeg * Math.PI / 180;
                const box = {
                    x: p.x1 || 0,
                    y: p.y1 || 0,
                    width: p.w1 || 100,
                    height: p.h1 || 100,
                    pixelCount: 0
                };

                if (Math.abs(angleDeg) > 0.5) {
                    const w = box.width;
                    const h = box.height;
                    box.rotatedRect = {
                        cx: box.x + w / 2,
                        cy: box.y + h / 2,
                        width: w,
                        height: h,
                        angle: angleRad
                    };
                    // Update AABB
                    const cosA = Math.abs(Math.cos(angleRad));
                    const sinA = Math.abs(Math.sin(angleRad));
                    box.width = Math.ceil(w * cosA + h * sinA);
                    box.height = Math.ceil(w * sinA + h * cosA);
                    box.x = Math.round(box.rotatedRect.cx - box.width / 2);
                    box.y = Math.round(box.rotatedRect.cy - box.height / 2);
                }

                // Import text config if present
                if (p.text) {
                    box.frameType = 'text';
                    box.text = {
                        content: p.text.content || '',
                        fontFamily: p.text.fontFamily || 'Arial',
                        fontSize: p.text.fontSize || 24,
                        color: p.text.color || '#000000',
                        bold: !!p.text.bold,
                        italic: !!p.text.italic,
                        align: p.text.align || 'left',
                        vAlign: p.text.vAlign || 'middle'
                    };
                }

                return box;
            });

            state.detectionResult.boxes = boxes;
            deselectFrame();
            drawDetectionResults(state.detectionResult);
            updateResultsTable(state.detectionResult.boxes);
            dom.detectedCount.textContent = `${boxes.length} khung phát hiện`;

            closeImportModal();
            showNotification(`✅ Đã import ${boxes.length} khung từ config`);

        } catch (err) {
            console.error('Import config error:', err);
            showNotification(`❌ Lỗi parse config: ${err.message}`);
        }
    }

    // ==============================
    // Canvas Drag Interactions
    // ==============================
    function getCanvasCoords(e) {
        const rect = dom.resultCanvas.getBoundingClientRect();
        const scaleX = dom.resultCanvas.width / rect.width;
        const scaleY = dom.resultCanvas.height / rect.height;
        return {
            x: (e.clientX - rect.left) * scaleX,
            y: (e.clientY - rect.top) * scaleY
        };
    }

    function hitTestFrames(cx, cy) {
        const boxes = state.detectionResult?.boxes;
        if (!boxes) return null;

        const handleSize = Math.max(12, Math.min(18, (state.detectionResult.imageWidth || 500) / 60));

        for (let i = boxes.length - 1; i >= 0; i--) {
            const box = boxes[i];

            if (box.rotatedRect) {
                const rr = box.rotatedRect;
                const dx = cx - rr.cx;
                const dy = cy - rr.cy;
                const cosA = Math.cos(-rr.angle);
                const sinA = Math.sin(-rr.angle);
                const localX = dx * cosA - dy * sinA;
                const localY = dx * sinA + dy * cosA;

                const hw = rr.width / 2;
                const hh = rr.height / 2;

                // Rotation handle
                const rotHandleY = -hh - 30;
                if (Math.abs(localX) < handleSize && Math.abs(localY - rotHandleY) < handleSize) {
                    return { frameIndex: i, hitType: 'rotate' };
                }

                // Corners
                const corners = [
                    { x: -hw, y: -hh, type: 'resize-tl' },
                    { x: hw, y: -hh, type: 'resize-tr' },
                    { x: -hw, y: hh, type: 'resize-bl' },
                    { x: hw, y: hh, type: 'resize-br' }
                ];
                for (const c of corners) {
                    if (Math.abs(localX - c.x) < handleSize && Math.abs(localY - c.y) < handleSize) {
                        return { frameIndex: i, hitType: c.type };
                    }
                }

                // Body
                if (localX >= -hw && localX <= hw && localY >= -hh && localY <= hh) {
                    return { frameIndex: i, hitType: 'move' };
                }
            } else {
                const x1 = box.x, y1 = box.y;
                const x2 = box.x + box.width, y2 = box.y + box.height;
                const midX = (x1 + x2) / 2;

                // Rotation handle
                if (Math.abs(cx - midX) < handleSize && Math.abs(cy - (y1 - 30)) < handleSize) {
                    return { frameIndex: i, hitType: 'rotate' };
                }

                // Corners
                const corners = [
                    { x: x1, y: y1, type: 'resize-tl' },
                    { x: x2, y: y1, type: 'resize-tr' },
                    { x: x1, y: y2, type: 'resize-bl' },
                    { x: x2, y: y2, type: 'resize-br' }
                ];
                for (const c of corners) {
                    if (Math.abs(cx - c.x) < handleSize && Math.abs(cy - c.y) < handleSize) {
                        return { frameIndex: i, hitType: c.type };
                    }
                }

                // Body
                if (cx >= x1 && cx <= x2 && cy >= y1 && cy <= y2) {
                    return { frameIndex: i, hitType: 'move' };
                }
            }
        }
        return null;
    }

    function onCanvasMouseDown(e) {
        // Skip frame interaction when Space is held (panning mode)
        if (zoom.spaceHeld) return;

        if (!state.detectionResult || state.activeTab !== 'result') return;

        const coords = getCanvasCoords(e);
        const hit = hitTestFrames(coords.x, coords.y);

        if (!hit) {
            deselectFrame();
            return;
        }

        selectFrame(hit.frameIndex);

        const box = state.detectionResult.boxes[hit.frameIndex];
        canvasInteraction = {
            mode: hit.hitType,
            startX: coords.x,
            startY: coords.y,
            origBox: JSON.parse(JSON.stringify(box)),
            frameIndex: hit.frameIndex
        };

        e.preventDefault();
    }

    function onCanvasMouseMove(e) {
        if (canvasInteraction.mode === 'idle') {
            // Only update cursor on hover
            if (!state.detectionResult || state.activeTab !== 'result') return;
            const rect = dom.resultCanvas.getBoundingClientRect();
            if (e.clientX < rect.left || e.clientX > rect.right ||
                e.clientY < rect.top || e.clientY > rect.bottom) return;

            const coords = getCanvasCoords(e);
            const hit = hitTestFrames(coords.x, coords.y);
            if (!hit) {
                dom.resultCanvas.style.cursor = 'default';
            } else if (hit.hitType === 'move') {
                dom.resultCanvas.style.cursor = 'move';
            } else if (hit.hitType === 'rotate') {
                dom.resultCanvas.style.cursor = 'grab';
            } else {
                const cursors = {
                    'resize-tl': 'nw-resize', 'resize-tr': 'ne-resize',
                    'resize-bl': 'sw-resize', 'resize-br': 'se-resize'
                };
                dom.resultCanvas.style.cursor = cursors[hit.hitType] || 'default';
            }
            return;
        }

        const coords = getCanvasCoords(e);
        const dx = coords.x - canvasInteraction.startX;
        const dy = coords.y - canvasInteraction.startY;
        const box = state.detectionResult.boxes[canvasInteraction.frameIndex];
        const orig = canvasInteraction.origBox;

        if (canvasInteraction.mode === 'move') {
            if (orig.rotatedRect) {
                box.rotatedRect.cx = orig.rotatedRect.cx + dx;
                box.rotatedRect.cy = orig.rotatedRect.cy + dy;
                box.x = Math.round(orig.x + dx);
                box.y = Math.round(orig.y + dy);
            } else {
                box.x = Math.round(orig.x + dx);
                box.y = Math.round(orig.y + dy);
            }
        } else if (canvasInteraction.mode === 'rotate') {
            const cx = orig.rotatedRect ? orig.rotatedRect.cx : orig.x + orig.width / 2;
            const cy = orig.rotatedRect ? orig.rotatedRect.cy : orig.y + orig.height / 2;
            let angle = Math.atan2(coords.x - cx, -(coords.y - cy));
            // Clamp to [-45°, 45°]
            angle = Math.max(-Math.PI / 4, Math.min(Math.PI / 4, angle));

            if (!box.rotatedRect) {
                box.rotatedRect = {
                    cx: orig.x + orig.width / 2,
                    cy: orig.y + orig.height / 2,
                    width: orig.width,
                    height: orig.height,
                    angle: 0
                };
            }
            box.rotatedRect.angle = angle;

            // Update AABB
            const cosA = Math.abs(Math.cos(angle));
            const sinA = Math.abs(Math.sin(angle));
            const w = box.rotatedRect.width;
            const h = box.rotatedRect.height;
            box.width = Math.ceil(w * cosA + h * sinA);
            box.height = Math.ceil(w * sinA + h * cosA);
            box.x = Math.round(box.rotatedRect.cx - box.width / 2);
            box.y = Math.round(box.rotatedRect.cy - box.height / 2);
        } else if (canvasInteraction.mode.startsWith('resize')) {
            if (orig.rotatedRect) {
                const angle = orig.rotatedRect.angle;
                const cosA = Math.cos(-angle);
                const sinA = Math.sin(-angle);
                const ldx = dx * cosA - dy * sinA;
                const ldy = dx * sinA + dy * cosA;

                let newW, newH, offsetX, offsetY;

                if (canvasInteraction.mode === 'resize-tl') {
                    newW = Math.max(20, orig.rotatedRect.width - ldx);
                    newH = Math.max(20, orig.rotatedRect.height - ldy);
                    offsetX = ldx / 2; offsetY = ldy / 2;
                } else if (canvasInteraction.mode === 'resize-tr') {
                    newW = Math.max(20, orig.rotatedRect.width + ldx);
                    newH = Math.max(20, orig.rotatedRect.height - ldy);
                    offsetX = ldx / 2; offsetY = ldy / 2;
                } else if (canvasInteraction.mode === 'resize-bl') {
                    newW = Math.max(20, orig.rotatedRect.width - ldx);
                    newH = Math.max(20, orig.rotatedRect.height + ldy);
                    offsetX = ldx / 2; offsetY = ldy / 2;
                } else {
                    newW = Math.max(20, orig.rotatedRect.width + ldx);
                    newH = Math.max(20, orig.rotatedRect.height + ldy);
                    offsetX = ldx / 2; offsetY = ldy / 2;
                }

                box.rotatedRect.width = newW;
                box.rotatedRect.height = newH;

                const cosA2 = Math.cos(angle);
                const sinA2 = Math.sin(angle);
                box.rotatedRect.cx = orig.rotatedRect.cx + offsetX * cosA2 - offsetY * sinA2;
                box.rotatedRect.cy = orig.rotatedRect.cy + offsetX * sinA2 + offsetY * cosA2;

                const ca = Math.abs(Math.cos(angle));
                const sa = Math.abs(Math.sin(angle));
                box.width = Math.ceil(newW * ca + newH * sa);
                box.height = Math.ceil(newW * sa + newH * ca);
                box.x = Math.round(box.rotatedRect.cx - box.width / 2);
                box.y = Math.round(box.rotatedRect.cy - box.height / 2);
            } else {
                if (canvasInteraction.mode === 'resize-br') {
                    box.width = Math.max(20, Math.round(orig.width + dx));
                    box.height = Math.max(20, Math.round(orig.height + dy));
                } else if (canvasInteraction.mode === 'resize-bl') {
                    box.x = Math.round(orig.x + dx);
                    box.width = Math.max(20, Math.round(orig.width - dx));
                    box.height = Math.max(20, Math.round(orig.height + dy));
                } else if (canvasInteraction.mode === 'resize-tr') {
                    box.y = Math.round(orig.y + dy);
                    box.width = Math.max(20, Math.round(orig.width + dx));
                    box.height = Math.max(20, Math.round(orig.height - dy));
                } else if (canvasInteraction.mode === 'resize-tl') {
                    box.x = Math.round(orig.x + dx);
                    box.y = Math.round(orig.y + dy);
                    box.width = Math.max(20, Math.round(orig.width - dx));
                    box.height = Math.max(20, Math.round(orig.height - dy));
                }
            }
        }

        drawDetectionResults(state.detectionResult);
        updateEditPanelFromBox(box);
        e.preventDefault();
    }

    function onCanvasMouseUp() {
        if (canvasInteraction.mode !== 'idle') {
            canvasInteraction.mode = 'idle';
            if (state.detectionResult) {
                updateResultsTable(state.detectionResult.boxes);
            }
        }
    }

    function updateEditPanelFromBox(box) {
        if (state.selectedFrameIndex < 0) return;
        if (box.rotatedRect) {
            dom.editX.value = Math.round(box.rotatedRect.cx - box.rotatedRect.width / 2);
            dom.editY.value = Math.round(box.rotatedRect.cy - box.rotatedRect.height / 2);
            dom.editW.value = Math.round(box.rotatedRect.width);
            dom.editH.value = Math.round(box.rotatedRect.height);
            dom.editAngle.value = parseFloat((box.rotatedRect.angle * 180 / Math.PI).toFixed(1));
        } else {
            dom.editX.value = Math.round(box.x);
            dom.editY.value = Math.round(box.y);
            dom.editW.value = Math.round(box.width);
            dom.editH.value = Math.round(box.height);
            dom.editAngle.value = 0;
        }
    }

    // ==============================
    // Zoom & Pan
    // ==============================
    function applyZoomTransform() {
        const inner = dom.canvasWrapper.querySelector('.canvas-inner');
        if (!inner) return;
        inner.style.transform = `translate(${zoom.panX}px, ${zoom.panY}px) scale(${zoom.scale})`;
        inner.style.transformOrigin = 'center center';

        // Update zoom indicator
        const zoomIndicator = document.getElementById('zoomIndicator');
        if (zoomIndicator) {
            const pct = Math.round(zoom.scale * 100);
            zoomIndicator.textContent = pct + '%';
            zoomIndicator.classList.toggle('zoom-active', zoom.scale !== 1);
        }

        // Show/hide reset button
        const resetBtn = document.getElementById('btnResetZoom');
        if (resetBtn) {
            resetBtn.classList.toggle('hidden', zoom.scale === 1 && zoom.panX === 0 && zoom.panY === 0);
        }
    }

    function resetZoom() {
        zoom.scale = 1;
        zoom.panX = 0;
        zoom.panY = 0;
        applyZoomTransform();
    }

    function onCanvasWheel(e) {
        if (!e.ctrlKey) return;
        e.preventDefault();

        const wrapperRect = dom.canvasWrapper.getBoundingClientRect();
        // Mouse position relative to wrapper center
        const mx = e.clientX - wrapperRect.left - wrapperRect.width / 2;
        const my = e.clientY - wrapperRect.top - wrapperRect.height / 2;

        const oldScale = zoom.scale;
        const zoomFactor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
        let newScale = oldScale * zoomFactor;
        newScale = Math.max(zoom.MIN_SCALE, Math.min(zoom.MAX_SCALE, newScale));

        // Zoom toward mouse cursor
        // P_screen = P_content * scale + pan + center
        // We want the point under the mouse to stay fixed:
        // (mx - panX) / oldScale == (mx - newPanX) / newScale
        zoom.panX = mx - (mx - zoom.panX) * (newScale / oldScale);
        zoom.panY = my - (my - zoom.panY) * (newScale / oldScale);
        zoom.scale = newScale;

        applyZoomTransform();
    }

    function onPanMouseDown(e) {
        // Middle mouse button, Ctrl+Left click, or Space+Left click for panning
        if (e.button === 1 || (e.button === 0 && e.ctrlKey && zoom.scale > 1) || (e.button === 0 && zoom.spaceHeld)) {
            e.preventDefault();
            e.stopPropagation();
            zoom.isPanning = true;
            zoom.panStartX = e.clientX;
            zoom.panStartY = e.clientY;
            zoom.panOriginX = zoom.panX;
            zoom.panOriginY = zoom.panY;
            dom.canvasWrapper.classList.add('space-pan-active');
        }
    }

    function onPanMouseMove(e) {
        if (!zoom.isPanning) return;
        e.preventDefault();
        zoom.panX = zoom.panOriginX + (e.clientX - zoom.panStartX);
        zoom.panY = zoom.panOriginY + (e.clientY - zoom.panStartY);
        applyZoomTransform();
    }

    function onPanMouseUp(e) {
        if (zoom.isPanning) {
            zoom.isPanning = false;
            dom.canvasWrapper.classList.remove('space-pan-active');
            if (!zoom.spaceHeld) {
                dom.canvasWrapper.classList.remove('space-pan-mode');
                // Restore page scroll
                document.documentElement.style.overflow = '';
                document.body.style.overflow = '';
            }
        }
    }

    // ==============================
    // Export Functions
    // ==============================
    function generateConfig(boxes) {
        return {
            configs: {
                placeholders: boxes.map(box => {
                    let entry;
                    if (box.rotatedRect) {
                        const rr = box.rotatedRect;
                        const angleDeg = parseFloat((rr.angle * 180 / Math.PI).toFixed(1));
                        entry = {
                            x1: Math.round(rr.cx - rr.width / 2),
                            y1: Math.round(rr.cy - rr.height / 2),
                            w1: Math.round(rr.width),
                            h1: Math.round(rr.height),
                            angle: angleDeg
                        };
                    } else {
                        entry = {
                            x1: box.x,
                            y1: box.y,
                            w1: box.width,
                            h1: box.height,
                            angle: 0
                        };
                    }

                    // Include text config if present
                    if (box.text && box.text.content) {
                        entry.text = {
                            content: box.text.content,
                            fontFamily: box.text.fontFamily || 'Arial',
                            fontSize: box.text.fontSize || 24,
                            color: box.text.color || '#000000',
                            bold: !!box.text.bold,
                            italic: !!box.text.italic,
                            align: box.text.align || 'left'
                        };
                    }

                    return entry;
                })
            }
        };
    }

    function copyCurrentConfig() {
        if (!state.detectionResult) return;

        const config = generateConfig(state.detectionResult.boxes);
        const configText = JSON.stringify(config, null, 2);

        navigator.clipboard.writeText(configText).then(() => {
            showNotification('✅ Config đã được copy vào clipboard!');
        }).catch(err => {
            console.error('Copy failed:', err);
            showNotification('❌ Không thể copy config');
        });
    }

    function displayBatchResults() {
        const html = state.batchResults.map((item, idx) => {
            const boxCount = item.result.boxes.length;
            const configPreview = JSON.stringify(item.config, null, 2);
            const thumbnail = createThumbnailWithBoxes(item.image, item.result.boxes);

            return `
                <div class="batch-result-item" style="padding: 15px; margin-bottom: 15px; border: 1px solid rgba(99, 102, 241, 0.2); border-radius: 8px; background: rgba(255, 255, 255, 0.02);">
                    <div style="display: flex; gap: 15px; margin-bottom: 10px;">
                        <div style="flex-shrink: 0;">
                            <img src="${thumbnail}" 
                                 class="batch-thumbnail" 
                                 data-index="${idx}"
                                 style="width: 150px; height: 150px; object-fit: contain; border-radius: 6px; background: rgba(0, 0, 0, 0.2); cursor: pointer; transition: transform 0.2s;"
                                 title="Click để xem chi tiết"
                                 onmouseover="this.style.transform='scale(1.05)'"
                                 onmouseout="this.style.transform='scale(1)'">
                        </div>
                        <div style="flex: 1;">
                            <div style="display: flex; justify-content: space-between; align-items: start; margin-bottom: 10px;">
                                <div>
                                    <strong style="color: #6366f1; font-size: 14px;">${item.filename}</strong>
                                    <div style="margin-top: 5px;">
                                        <span style="color: #888; font-size: 12px;">
                                            📐 ${item.result.imageWidth} × ${item.result.imageHeight} px
                                        </span>
                                        <span style="margin-left: 10px; padding: 2px 8px; background: rgba(99, 102, 241, 0.1); border-radius: 4px; font-size: 12px; color: #6366f1;">
                                            ${boxCount} khung
                                        </span>
                                    </div>
                                </div>
                                <div style="display: flex; gap: 8px;">
                                    <button class="btn-view-detail" data-index="${idx}" 
                                            style="padding: 6px 12px; border-radius: 6px; border: 1px solid #a855f7; background: rgba(168, 85, 247, 0.1); color: #a855f7; cursor: pointer; font-size: 12px; white-space: nowrap;">
                                        👁️ Xem
                                    </button>
                                    <button class="btn-copy-single" data-index="${idx}" 
                                            style="padding: 6px 12px; border-radius: 6px; border: 1px solid #6366f1; background: rgba(99, 102, 241, 0.1); color: #6366f1; cursor: pointer; font-size: 12px; white-space: nowrap;">
                                        📋 Copy
                                    </button>
                                </div>
                            </div>
                            <details style="margin-top: 10px;">
                                <summary style="cursor: pointer; color: #888; font-size: 13px;">📄 Xem config JSON</summary>
                                <pre style="margin-top: 10px; padding: 10px; background: rgba(0, 0, 0, 0.2); border-radius: 6px; font-size: 11px; overflow-x: auto; max-height: 200px;">${configPreview}</pre>
                            </details>
                        </div>
                    </div>
                </div>
            `;
        }).join('');

        dom.batchResultsList.innerHTML = html;

        // Copy config button
        document.querySelectorAll('.btn-copy-single').forEach(btn => {
            btn.addEventListener('click', function () {
                const idx = parseInt(this.dataset.index);
                const config = state.batchResults[idx].config;
                const configText = JSON.stringify(config, null, 2);

                navigator.clipboard.writeText(configText).then(() => {
                    this.textContent = '✅ Copied!';
                    setTimeout(() => {
                        this.textContent = '📋 Copy';
                    }, 2000);
                });
            });
        });

        // View detail button + thumbnail click
        const viewDetailHandlers = document.querySelectorAll('.btn-view-detail, .batch-thumbnail');
        viewDetailHandlers.forEach(el => {
            el.addEventListener('click', function () {
                const idx = parseInt(this.dataset.index);
                viewBatchItemDetail(idx);
            });
        });
    }

    function viewBatchItemDetail(index) {
        const item = state.batchResults[index];
        if (!item) return;

        // Mark as viewing batch item
        state.viewingBatchItem = true;

        // Switch to single image mode temporarily
        state.image = item.image;
        state.detectionResult = item.result;

        // Hide batch panel, show single result panel
        dom.batchResultsPanel.classList.add('hidden');
        document.getElementById('resultsPanel').classList.remove('hidden');

        // Draw on canvas
        drawDetectionResults(item.result);
        updateResultsTable(item.result.boxes);
        switchTab('result');

        // Update image size info
        dom.imageSize.textContent = `${item.result.imageWidth} × ${item.result.imageHeight} px`;

        // Update button
        updateNewImageButton();

        // Show notification
        showNotification(`📸 Đang xem: ${item.filename}`);
    }

    function exportAllConfigs() {
        if (state.batchResults.length === 0) return;

        const allConfigs = {};
        state.batchResults.forEach(item => {
            allConfigs[item.filename] = item.config;
        });

        downloadFile(
            JSON.stringify(allConfigs, null, 2),
            'all-configs.json',
            'application/json'
        );
    }

    function copyAllConfigs() {
        if (state.batchResults.length === 0) return;

        const allConfigs = {};
        state.batchResults.forEach(item => {
            allConfigs[item.filename] = item.config;
        });

        const configText = JSON.stringify(allConfigs, null, 2);

        navigator.clipboard.writeText(configText).then(() => {
            showNotification('✅ Tất cả configs đã được copy vào clipboard!');
        }).catch(err => {
            console.error('Copy failed:', err);
            showNotification('❌ Không thể copy configs');
        });
    }

    function showNotification(message) {
        const notification = document.createElement('div');
        notification.textContent = message;
        notification.style.cssText = `
            position: fixed;
            top: 20px;
            right: 20px;
            padding: 15px 25px;
            background: rgba(99, 102, 241, 0.95);
            color: white;
            border-radius: 8px;
            box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
            z-index: 10000;
            font-weight: 600;
            animation: slideIn 0.3s ease;
        `;

        document.body.appendChild(notification);

        setTimeout(() => {
            notification.style.animation = 'slideOut 0.3s ease';
            setTimeout(() => notification.remove(), 300);
        }, 2000);
    }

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
