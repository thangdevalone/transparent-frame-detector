/**
 * Frame Detector Engine v3.1
 * 
 * Multi-strategy computer vision pipeline for detecting rectangular frames.
 * 
 * Strategy A: "Transparency-based detection" (NEW - highest priority)
 *   Detects transparent regions (alpha < 128) in PNG images.
 *   Photo strip templates often use transparent cut-out regions as frame cells.
 * 
 * Strategy B: "Edge-based contour detection"
 *   Uses Sobel edge detection → binary edge map → contour tracing → 
 *   rectangle fitting to find bounded rectangular regions.
 * 
 * Strategy C: "Brightness region detection" (fallback)
 *   Traditional thresholding approach with morphological close + fill.
 * 
 * The detector automatically picks the best strategy based on image analysis 
 * and allows the user to toggle between light/dark frame detection modes.
 */

class FrameDetector {
    constructor() {
        this.offscreenCanvas = document.createElement('canvas');
        this.offscreenCtx = this.offscreenCanvas.getContext('2d', { willReadFrequently: true });
    }

    /**
     * Main detection pipeline
     */
    detect(image, params = {}) {
        const {
            threshold = 220,
            minAreaPercent = 2.0,
            mergeDistance = 15,
            padding = 6,
            mode = 'auto' // 'auto', 'light', 'dark', 'edge'
        } = params;

        const width = image.naturalWidth || image.width;
        const height = image.naturalHeight || image.height;

        this.offscreenCanvas.width = width;
        this.offscreenCanvas.height = height;
        this.offscreenCtx.drawImage(image, 0, 0, width, height);

        const imageData = this.offscreenCtx.getImageData(0, 0, width, height);
        const pixels = imageData.data;
        const grayscale = this._toGrayscale(pixels, width, height);
        const blurred = this._gaussianBlur(grayscale, width, height, 2);

        let effectiveMode = mode;
        const minArea = width * height * (minAreaPercent / 100);

        let binary;
        let transparencyBgBox = null;
        if (mode === 'auto') {
            // Multi-strategy: try all approaches and pick the best result
            const strategies = [];

            // Strategy 0 (highest priority if applicable): Transparency detection
            // Detects BOTH interior transparent cutouts AND the background transparent area
            // Uses a two-pass approach:
            //   Pass 1: Interior cutouts (erode → removeBorderRegions → dilate)
            //   Pass 2: Background = ONE bounding box of all border-connected transparent pixels
            if (this._hasTransparency(pixels, width, height)) {
                const binTransparent = this._detectTransparentRegions(pixels, width, height);
                
                // === Pass 1: Interior cutouts ===
                const erodeRadius = Math.max(3, Math.round(Math.min(width, height) / 120));
                let transEroded = this._erode(binTransparent, width, height, erodeRadius);
                // Remove border-connected regions to isolate interior cutouts
                transEroded = this._removeBorderRegions(transEroded, width, height);
                const margin = Math.max(3, Math.round(Math.min(width, height) / 200));
                let interiorClean = this._dilate(transEroded, width, height, erodeRadius + margin);
                interiorClean = this._dilate(interiorClean, width, height, 3);
                interiorClean = this._erode(interiorClean, width, height, 3);
                interiorClean = this._fillHoles(interiorClean, width, height);
                
                // Create a clean mask for PCA angle computation:
                // Dilate back by exactly erodeRadius (no extra margin) to closely
                // match the original shape. This avoids morphological distortion
                // that skews PCA angle estimates.
                let rawForPCA = this._dilate(transEroded, width, height, erodeRadius);
                rawForPCA = this._fillHoles(rawForPCA, width, height);
                
                // === Pass 2: Background bounding box ===
                // Find border-connected transparent pixels on the ORIGINAL mask (pre-erode)
                // and compute a single merged bounding box for them
                let bgBox = null;
                const borderConnected = this._getBorderConnectedMask(binTransparent, width, height);
                let bgMinX = width, bgMinY = height, bgMaxX = 0, bgMaxY = 0;
                let bgPixelCount = 0;
                for (let y = 0; y < height; y++) {
                    for (let x = 0; x < width; x++) {
                        if (borderConnected[y * width + x] === 1) {
                            bgMinX = Math.min(bgMinX, x);
                            bgMinY = Math.min(bgMinY, y);
                            bgMaxX = Math.max(bgMaxX, x);
                            bgMaxY = Math.max(bgMaxY, y);
                            bgPixelCount++;
                        }
                    }
                }
                if (bgPixelCount > minArea) {
                    bgBox = {
                        x: bgMinX, y: bgMinY,
                        width: bgMaxX - bgMinX + 1,
                        height: bgMaxY - bgMinY + 1,
                        pixelCount: bgPixelCount
                    };
                }
                
                // Count: interior boxes + background (if exists)
                const interiorCount = this._countValidBoxes(interiorClean, width, height, minArea);
                const totalCount = interiorCount + (bgBox ? 1 : 0);
                
                strategies.push({
                    binary: interiorClean,
                    rawForPCA: rawForPCA,
                    count: totalCount,
                    mode: 'transparent',
                    priority: true,
                    bgBox: bgBox,
                    morphExpansion: margin
                });
            }

            // Strategy 1: Whiteness detection (low saturation + high brightness)
            const binWhite = this._detectWhiteRegions(pixels, width, height);
            let whiteClean = this._dilate(binWhite, width, height, 3);
            whiteClean = this._erode(whiteClean, width, height, 3);
            whiteClean = this._fillHoles(whiteClean, width, height);
            const countWhite = this._countValidBoxes(whiteClean, width, height, minArea);
            strategies.push({ binary: whiteClean, count: countWhite, mode: 'light' });

            // Strategy 2: Edge-based detection (for dark widgets, general use)
            const binEdge = this._edgeBasedDetection(blurred, width, height);
            const countEdge = this._countValidBoxes(binEdge, width, height, minArea);
            strategies.push({ binary: binEdge, count: countEdge, mode: 'edge' });

            // Strategy 3: Row variance projection (for photo strip templates)
            // Analyze horizontal rows to find frame boundaries
            const binProj = this._projectionBasedDetection(grayscale, pixels, width, height, minArea);
            if (binProj) {
                const countProj = this._countValidBoxes(binProj, width, height, minArea);
                strategies.push({ binary: binProj, count: countProj, mode: 'light' });
            }

            // Pick strategy with the most valid boxes (prefer 2-20 range)
            // Priority strategies (transparency) win when they produce valid results
            // For transparency, even 1 box is valid (single cutout frame)
            strategies.sort((a, b) => {
                const aMin = a.priority ? 1 : 2;
                const bMin = b.priority ? 1 : 2;
                const aValid = a.count >= aMin && a.count <= 20;
                const bValid = b.count >= bMin && b.count <= 20;
                // Priority strategies (transparency) win when valid
                if (a.priority && aValid) return -1;
                if (b.priority && bValid) return 1;
                if (aValid && !bValid) return -1;
                if (!aValid && bValid) return 1;
                return b.count - a.count;
            });

            binary = strategies[0].binary;
            effectiveMode = strategies[0].mode;
            transparencyBgBox = strategies[0].bgBox || null;
            var morphExpansion = strategies[0].morphExpansion || 0;
            var rawForPCA = strategies[0].rawForPCA || null;
        } else if (effectiveMode === 'edge') {
            binary = this._edgeBasedDetection(blurred, width, height);
        } else if (effectiveMode === 'dark') {
            const invThreshold = 255 - threshold;
            binary = this._threshold(blurred, width, height, invThreshold);
            for (let i = 0; i < binary.length; i++) {
                binary[i] = binary[i] === 1 ? 0 : 1;
            }
            binary = this._morphClose(binary, width, height);
            binary = this._fillHoles(binary, width, height);
        } else {
            // 'light' mode: use high threshold for pure white frames
            const highThresh = Math.max(threshold, 245);
            binary = this._threshold(blurred, width, height, highThresh);
            binary = this._morphClose(binary, width, height);
            binary = this._fillHoles(binary, width, height);
        }

        // Connected components
        const { labels, numLabels } = this._connectedComponents(binary, width, height);
        let boxes = this._extractBoundingBoxes(labels, numLabels, width, height);

        // Filter by area (reuse minArea from fallback check above, or compute if not auto)
        boxes = boxes.filter(box => (box.width * box.height) >= minArea);

        // Filter by rectangularity
        boxes = boxes.filter(box => {
            const bboxArea = box.width * box.height;
            const fillRatio = box.pixelCount / bboxArea;
            return fillRatio > 0.3;
        });

        // Filter: not the entire image  
        boxes = boxes.filter(b => {
            const coverage = (b.width * b.height) / (width * height);
            return coverage < 0.85;
        });

        // Merge nearby first (consolidate fragments)
        if (mergeDistance > 0) {
            boxes = this._mergeBoxes(boxes, mergeDistance);
        }


        // Smart split: If a box is significantly taller than the median,
        // try to split it by finding horizontal gaps using grayscale intensity
        // This runs AFTER merge to prevent re-merging of split results
        boxes = this._smartSplitBoxes(boxes, grayscale, width, height, minArea);

        // Normalize sizes: make all boxes the same dimensions (median w/h)
        if (boxes.length >= 2) {
            boxes = this._normalizeSizes(boxes, width, height);
        }

        // For transparency mode: compute rotated bounding boxes for interior frames
        // Use rawForPCA mask (no morph expansion) for accurate PCA angle computation
        if (effectiveMode === 'transparent') {
            const pcaMask = rawForPCA || binary;
            boxes = boxes.map(box => {
                const rotated = this._computeRotatedRect(pcaMask, width, height, box, 0);
                return rotated ? { ...box, rotatedRect: rotated } : box;
            });
        }

        // For transparency mode: add the pre-computed background box
        if (effectiveMode === 'transparent' && transparencyBgBox) {
            boxes.push(transparencyBgBox);
        }

        // Apply padding (expand each box outward)
        if (padding !== 0) {
            boxes = boxes.map(box => {
                const padded = {
                    ...box,
                    x: Math.max(0, box.x - padding),
                    y: Math.max(0, box.y - padding),
                    width: Math.min(width - Math.max(0, box.x - padding), box.width + padding * 2),
                    height: Math.min(height - Math.max(0, box.y - padding), box.height + padding * 2),
                };
                if (box.rotatedRect) {
                    padded.rotatedRect = {
                        ...box.rotatedRect,
                        width: box.rotatedRect.width + padding * 2,
                        height: box.rotatedRect.height + padding * 2
                    };
                }
                return padded;
            });
        }

        // Sort top-to-bottom, left-to-right
        boxes.sort((a, b) => {
            const yDiff = a.y - b.y;
            if (Math.abs(yDiff) > 30) return yDiff;
            return a.x - b.x;
        });

        const binaryImageData = this._createBinaryImageData(binary, width, height);

        return {
            boxes,
            binaryImageData,
            imageWidth: width,
            imageHeight: height,
            detectedMode: effectiveMode
        };
    }

    /**
     * Compute the minimum-area rotated bounding rectangle for a region using PCA.
     * Returns { cx, cy, width, height, angle } where angle is in radians.
     * Constrains scan to the box region to handle multi-region images correctly.
     */
    _computeRotatedRect(binary, imgWidth, imgHeight, box, shrink) {
        if (!shrink) shrink = 0;

        const scanMargin = 5;
        const scanMinX = Math.max(0, box.x - scanMargin);
        const scanMaxX = Math.min(imgWidth - 1, box.x + box.width + scanMargin);
        const scanMinY = Math.max(0, box.y - scanMargin);
        const scanMaxY = Math.min(imgHeight - 1, box.y + box.height + scanMargin);

        let sumX = 0, sumY = 0, sumXX = 0, sumYY = 0, sumXY = 0, count = 0;

        for (let y = scanMinY; y <= scanMaxY; y++) {
            for (let x = scanMinX; x <= scanMaxX; x++) {
                if (binary[y * imgWidth + x] === 1) {
                    sumX += x;
                    sumY += y;
                    sumXX += x * x;
                    sumYY += y * y;
                    sumXY += x * y;
                    count++;
                }
            }
        }

        if (count < 50) return null;

        const cx = sumX / count;
        const cy = sumY / count;

        const sxx = sumXX / count - cx * cx;
        const syy = sumYY / count - cy * cy;
        const sxy = sumXY / count - cx * cy;

        let angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);

        // Normalize angle to [-π/4, π/4] range.
        // PCA can return angles near ±90° for tall rectangles that are slightly
        // tilted. E.g. a portrait rect tilted 7° clockwise gives PCA angle ≈ 83°.
        // Normalizing to [-45°,45°] extracts the actual tilt from the nearest axis.
        while (angle > Math.PI / 4) angle -= Math.PI / 2;
        while (angle < -Math.PI / 4) angle += Math.PI / 2;

        // Skip rotation for very small tilt angles (< ~1.7°) — likely noise
        if (Math.abs(angle) < 0.03) return null;

        // Compute tight rotated bounding box
        const cosA = Math.cos(-angle);
        const sinA = Math.sin(-angle);
        let rMinX = Infinity, rMinY = Infinity, rMaxX = -Infinity, rMaxY = -Infinity;

        for (let y = scanMinY; y <= scanMaxY; y++) {
            for (let x = scanMinX; x <= scanMaxX; x++) {
                if (binary[y * imgWidth + x] === 1) {
                    const dx = x - cx;
                    const dy = y - cy;
                    const rx = dx * cosA - dy * sinA;
                    const ry = dx * sinA + dy * cosA;
                    rMinX = Math.min(rMinX, rx);
                    rMinY = Math.min(rMinY, ry);
                    rMaxX = Math.max(rMaxX, rx);
                    rMaxY = Math.max(rMaxY, ry);
                }
            }
        }

        // Use direct PCA tight bounding box dimensions minus morph expansion
        const W = (rMaxX - rMinX) - 2 * shrink;
        const H = (rMaxY - rMinY) - 2 * shrink;

        if (W <= 0 || H <= 0) return null;

        // Use bb geometric center (not PCA centroid) for accurate positioning
        const rcx = (rMinX + rMaxX) / 2;
        const rcy = (rMinY + rMaxY) / 2;
        const cosA2 = Math.cos(angle);
        const sinA2 = Math.sin(angle);
        const actualCx = cx + rcx * cosA2 - rcy * sinA2;
        const actualCy = cy + rcx * sinA2 + rcy * cosA2;

        return {
            cx: actualCx,
            cy: actualCy,
            width: W,
            height: H,
            angle: angle
        };
    }

    /**
     * Quick count of valid boxes in a binary mask (for strategy comparison)
     */
    _countValidBoxes(binary, width, height, minArea) {
        const { labels, numLabels } = this._connectedComponents(binary, width, height);
        const boxes = this._extractBoundingBoxes(labels, numLabels, width, height);
        return boxes.filter(b => {
            const area = b.width * b.height;
            const coverage = area / (width * height);
            const fillRatio = b.pixelCount / area;
            return area >= minArea && coverage < 0.85 && fillRatio > 0.3;
        }).length;
    }

    /**
     * Quick check: does this image have significant transparency?
     * Samples pixels to avoid scanning the entire image.
     */
    _hasTransparency(pixels, width, height) {
        let transparentCount = 0;
        const total = width * height;
        const sampleCount = Math.min(total, 10000);
        const step = Math.max(1, Math.floor(total / sampleCount));
        let sampled = 0;
        for (let i = 0; i < total; i += step) {
            if (pixels[i * 4 + 3] < 128) transparentCount++;
            sampled++;
        }
        // Consider image has transparency if >1% of sampled pixels are transparent
        return (transparentCount / sampled) > 0.01;
    }

    /**
     * Detect transparent regions in PNG images.
     * Photo strip templates often use transparent cut-out areas as frame cells.
     * Transparent pixels (alpha < 128) are marked as foreground.
     */
    _detectTransparentRegions(pixels, width, height, alphaThreshold) {
        if (alphaThreshold === undefined) alphaThreshold = 128;
        const result = new Uint8Array(width * height);
        for (let i = 0; i < width * height; i++) {
            const alpha = pixels[i * 4 + 3];
            if (alpha < alphaThreshold) {
                result[i] = 1;
            }
        }
        return result;
    }

    /**
     * Detect white/near-white regions using color saturation analysis.
     * White pixels have HIGH brightness AND LOW color saturation (channels are similar).
     * This separates white frames from colored/patterned backgrounds.
     */
    _detectWhiteRegions(pixels, width, height) {
        const result = new Uint8Array(width * height);
        for (let i = 0; i < width * height; i++) {
            const r = pixels[i * 4];
            const g = pixels[i * 4 + 1];
            const b = pixels[i * 4 + 2];
            const alpha = pixels[i * 4 + 3];
            
            // Skip transparent pixels - they are NOT white
            if (alpha < 128) continue;
            
            const brightness = 0.299 * r + 0.587 * g + 0.114 * b;
            const maxC = Math.max(r, g, b);
            const minC = Math.min(r, g, b);
            const saturation = maxC - minC;
            
            if (brightness > 200 && saturation < 30) {
                result[i] = 1;
            }
        }
        return result;
    }

    /**
     * Projection-based detection for photo strip templates.
     * Analyzes row-by-row variance to find uniform rectangular regions (frames)
     * separated by non-uniform regions (borders/decorations).
     */
    _projectionBasedDetection(grayscale, pixels, width, height, minArea) {
        // Step 1: Compute per-row standard deviation of grayscale values
        const rowVariance = new Float32Array(height);
        for (let y = 0; y < height; y++) {
            let sum = 0, sumSq = 0;
            for (let x = 0; x < width; x++) {
                const v = grayscale[y * width + x];
                sum += v;
                sumSq += v * v;
            }
            const mean = sum / width;
            rowVariance[y] = Math.sqrt(sumSq / width - mean * mean);
        }

        // Step 2: Smooth the variance profile
        const smoothed = this._smoothArray(Array.from(rowVariance), Math.max(3, Math.round(height / 100)));

        // Step 3: Find the threshold between "low variance" (frame interior) and "high variance" (borders)
        const sorted = [...smoothed].sort((a, b) => a - b);
        const medianVar = sorted[Math.floor(sorted.length / 2)];
        // Use adaptive threshold: rows with variance < median are "uniform" (likely frame interior)
        const varThreshold = medianVar * 0.8;

        // Step 4: Find contiguous bands of low variance (frame candidates)
        const bands = [];
        let inBand = false;
        let bandStart = 0;
        const minBandHeight = height / 20; // Minimum frame height

        for (let y = 0; y < height; y++) {
            const isLow = smoothed[y] < varThreshold;
            if (isLow && !inBand) {
                inBand = true;
                bandStart = y;
            } else if (!isLow && inBand) {
                inBand = false;
                const bandHeight = y - bandStart;
                if (bandHeight >= minBandHeight) {
                    bands.push({ y: bandStart, h: bandHeight });
                }
            }
        }
        if (inBand) {
            const bandHeight = height - bandStart;
            if (bandHeight >= minBandHeight) {
                bands.push({ y: bandStart, h: bandHeight });
            }
        }

        if (bands.length < 2) return null;

        // Step 5: Find horizontal extent by analyzing column variance
        const colVariance = new Float32Array(width);
        for (let x = 0; x < width; x++) {
            let sum = 0, sumSq = 0;
            for (let y = 0; y < height; y++) {
                const v = grayscale[y * width + x];
                sum += v;
                sumSq += v * v;
            }
            const mean = sum / height;
            colVariance[x] = Math.sqrt(sumSq / height - mean * mean);
        }

        // Find the horizontal frame region (columns with lowest variance)
        const colSmoothed = this._smoothArray(Array.from(colVariance), Math.max(3, Math.round(width / 50)));
        const colSorted = [...colSmoothed].sort((a, b) => a - b);
        const colMedian = colSorted[Math.floor(colSorted.length / 2)];
        const colThreshold = colMedian * 0.9;

        let frameLeft = 0, frameRight = width - 1;
        // Find leftmost and rightmost columns that are "uniform" across most rows
        for (let x = 0; x < width; x++) {
            if (colSmoothed[x] < colThreshold) { frameLeft = x; break; }
        }
        for (let x = width - 1; x >= 0; x--) {
            if (colSmoothed[x] < colThreshold) { frameRight = x; break; }
        }

        // Step 6: Build binary mask from detected rectangles
        const result = new Uint8Array(width * height);
        const frameWidth = frameRight - frameLeft;
        
        for (const band of bands) {
            const area = frameWidth * band.h;
            if (area < minArea) continue;
            
            for (let y = band.y; y < band.y + band.h; y++) {
                for (let x = frameLeft; x <= frameRight; x++) {
                    result[y * width + x] = 1;
                }
            }
        }
        
        return result;
    }

    /**
     * Analyze image to decide detection mode
     */
    _analyzeImage(grayscale, width, height, threshold) {
        // Count bright vs dark pixels
        let brightCount = 0;
        let darkCount = 0;
        const total = width * height;

        for (let i = 0; i < total; i++) {
            if (grayscale[i] >= threshold) brightCount++;
            if (grayscale[i] < 80) darkCount++;
        }

        const brightRatio = brightCount / total;
        const darkRatio = darkCount / total;

        // If mostly bright → likely light frames on a background, use 'light'
        // If mostly dark → likely needs edge detection
        // Mixed → try edge detection
        if (brightRatio > 0.4) {
            return 'light';
        } else if (darkRatio > 0.5) {
            return 'edge';
        } else {
            return 'edge';
        }
    }

    /**
     * Edge-based rectangle detection
     * Uses Sobel edge detection → strong edges → flood fill enclosed regions
     * Optimized for accuracy with minimal morphological distortion
     */
    _edgeBasedDetection(grayscale, width, height) {
        // Step 1: Sobel edge detection
        const edges = this._sobelEdges(grayscale, width, height);

        // Step 2: Threshold edges (adaptive)
        const edgeBinary = this._thresholdEdges(edges, width, height);

        // Step 3: Dilate edges minimally to close small gaps in edges
        const dilatedEdges = this._dilate(edgeBinary, width, height, 1);

        // Step 4: Invert to get enclosed regions
        const inverted = new Uint8Array(width * height);
        for (let i = 0; i < inverted.length; i++) {
            inverted[i] = dilatedEdges[i] === 1 ? 0 : 1;
        }

        // Step 5: Remove border-connected regions (background)
        const enclosed = this._removeBorderRegions(inverted, width, height);

        // Step 6: Light morphological close (small kernel) to fill tiny internal holes 
        // without expanding the shape significantly
        const lightKernel = Math.max(2, Math.round(Math.min(width, height) / 120));
        let cleaned = this._dilate(enclosed, width, height, lightKernel);
        cleaned = this._erode(cleaned, width, height, lightKernel);

        // Step 7: Fill remaining holes inside detected regions
        cleaned = this._fillHoles(cleaned, width, height);

        // Step 8: Light vertical opening to break thin horizontal bridges
        const openRadius = Math.max(3, Math.round(Math.min(width, height) / 50));
        let result = this._erodeVertical(cleaned, width, height, openRadius);
        result = this._dilateVertical(result, width, height, openRadius);

        return result;
    }

    /**
     * Vertical-only erosion (for breaking horizontal bridges between stacked cards)
     */
    _erodeVertical(data, width, height, radius) {
        const result = new Uint8Array(data.length);
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                let allSet = true;
                const sy = Math.max(0, y - radius), ey = Math.min(height - 1, y + radius);
                for (let ny = sy; ny <= ey && allSet; ny++) {
                    if (data[ny * width + x] === 0) allSet = false;
                }
                result[y * width + x] = allSet ? 1 : 0;
            }
        }
        return result;
    }

    /**
     * Vertical-only dilation
     */
    _dilateVertical(data, width, height, radius) {
        const result = new Uint8Array(data.length);
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                let found = false;
                const sy = Math.max(0, y - radius), ey = Math.min(height - 1, y + radius);
                for (let ny = sy; ny <= ey && !found; ny++) {
                    if (data[ny * width + x] === 1) found = true;
                }
                result[y * width + x] = found ? 1 : 0;
            }
        }
        return result;
    }

    /**
     * Normalize box sizes: make all boxes use the same width and height
     * (median dimensions), centered on their original center position.
     * This ensures detected frames of the same type have consistent sizing.
     * 
     * IMPORTANT: Only normalizes when boxes have similar dimensions.
     * If boxes vary significantly (e.g., mixed shapes like camera + heart + rectangle),
     * normalization is skipped to preserve the original diverse dimensions.
     */
    _normalizeSizes(boxes, imgWidth, imgHeight) {
        if (boxes.length < 2) return boxes;

        const widths = boxes.map(b => b.width).sort((a, b) => a - b);
        const heights = boxes.map(b => b.height).sort((a, b) => a - b);
        
        const targetW = widths[Math.floor(widths.length / 2)];
        const targetH = heights[Math.floor(heights.length / 2)];

        // Check if boxes are similar enough to normalize.
        // Calculate how much each box deviates from the median dimensions.
        // If the max deviation is > 20%, the boxes are intentionally different sizes.
        const maxWidthDeviation = Math.max(...boxes.map(b => Math.abs(b.width - targetW) / targetW));
        const maxHeightDeviation = Math.max(...boxes.map(b => Math.abs(b.height - targetH) / targetH));

        if (maxWidthDeviation > 0.2 || maxHeightDeviation > 0.2) {
            // Boxes have significantly different sizes — skip normalization
            return boxes;
        }

        // Also check fill ratio consistency — if shapes are very different
        // (e.g., heart vs rectangle), fill ratios will differ significantly
        const fillRatios = boxes.map(b => b.pixelCount / (b.width * b.height));
        const maxFill = Math.max(...fillRatios);
        const minFill = Math.min(...fillRatios);
        if (maxFill - minFill > 0.3) {
            // Shapes are fundamentally different — skip normalization
            return boxes;
        }
        
        return boxes.map(box => {
            // Center of the original box
            const cx = box.x + box.width / 2;
            const cy = box.y + box.height / 2;
            
            // New position centered on the same point
            let newX = Math.round(cx - targetW / 2);
            let newY = Math.round(cy - targetH / 2);
            
            // Clamp to image bounds
            newX = Math.max(0, Math.min(imgWidth - targetW, newX));
            newY = Math.max(0, Math.min(imgHeight - targetH, newY));
            
            return {
                x: newX,
                y: newY,
                width: targetW,
                height: targetH,
                pixelCount: box.pixelCount
            };
        });
    }

    /**
     * Smart split: analyze boxes and split oversized ones by finding horizontal gaps
     * in the binary mask. This handles cases where adjacent cards are connected by
     * small elements like text bridges.
     */
    _smartSplitBoxes(boxes, grayscale, width, height, minArea) {
        if (boxes.length < 2) {
            // Need at least one "normal" box to establish reference height
            // If only 1 box, try to split it anyway if it's very tall
            if (boxes.length === 1) {
                const box = boxes[0];
                const splits = this._findSplitPoints(box, grayscale, width, height);
                if (splits.length > 0) {
                    return this._applySplits(box, splits, minArea);
                }
            }
            return boxes;
        }

        // Find median height of all boxes
        const heights = boxes.map(b => b.height).sort((a, b) => a - b);
        const medianHeight = heights[Math.floor(heights.length / 2)];

        const result = [];
        for (const box of boxes) {
            // If box height is more than 1.6x the median, try to split
            if (box.height > medianHeight * 1.6 && boxes.length >= 2) {
                const splits = this._findSplitPoints(box, grayscale, width, height);
                if (splits.length > 0) {
                    const subBoxes = this._applySplits(box, splits, minArea);
                    result.push(...subBoxes);
                } else {
                    result.push(box);
                }
            } else {
                result.push(box);
            }
        }
        return result;
    }

    /**
     * Find horizontal split points by analyzing grayscale intensity GRADIENT.
     * Instead of looking for absolute dark/bright rows, we detect transitions
     * in brightness that indicate card boundaries. This works for both
     * dark cards on light bg and light cards on dark bg.
     */
    _findSplitPoints(box, grayscale, width, height) {
        const splits = [];
        
        // Compute average brightness per row in the center 60%
        const marginX = Math.floor(box.width * 0.2);
        const scanWidth = Math.max(1, box.width - marginX * 2);
        
        const rowBrightness = [];
        for (let y = box.y; y < box.y + box.height && y < height; y++) {
            let sum = 0;
            for (let x = box.x + marginX; x < box.x + box.width - marginX && x < width; x++) {
                sum += grayscale[y * width + x];
            }
            rowBrightness.push(sum / scanWidth);
        }

        if (rowBrightness.length < 20) return splits;

        // Smooth the brightness profile to reduce noise
        const smoothed = this._smoothArray(rowBrightness, 3);

        // Compute gradient (1st derivative)
        const gradient = [];
        for (let i = 1; i < smoothed.length; i++) {
            gradient.push(smoothed[i] - smoothed[i-1]);
        }

        // Compute absolute deviation from median brightness
        const sorted = [...smoothed].sort((a, b) => a - b);
        const medianBrightness = sorted[Math.floor(sorted.length / 2)];
        
        const deviations = smoothed.map(v => Math.abs(v - medianBrightness));

        // Find regions where brightness deviates significantly from median
        // This catches gaps regardless of whether they're brighter or darker than cards
        const maxDev = Math.max(...deviations);
        const devThreshold = maxDev * 0.3;
        const minGapSize = 2;
        
        // Don't look at the very top/bottom 15%
        const startOffset = Math.floor(smoothed.length * 0.15);
        const endOffset = Math.floor(smoothed.length * 0.85);
        
        let inGap = false;
        let gapStart = -1;
        
        for (let i = startOffset; i < endOffset; i++) {
            if (deviations[i] > devThreshold) {
                if (!inGap) {
                    gapStart = i;
                    inGap = true;
                }
            } else {
                if (inGap && (i - gapStart) >= minGapSize) {
                    const splitY = box.y + gapStart + Math.floor((i - gapStart) / 2);
                    splits.push(splitY);
                }
                inGap = false;
            }
        }

        // Fallback: if no splits found by deviation, try gradient peaks
        // (look for strong brightness changes)
        if (splits.length === 0) {
            const absGradient = gradient.map(Math.abs);
            const maxGrad = Math.max(...absGradient);
            const gradThreshold = maxGrad * 0.4;
            
            // Find pairs of strong gradient peaks (one positive, one negative)
            // These bracket the gap between cards
            for (let i = startOffset; i < endOffset - 1; i++) {
                if (absGradient[i] > gradThreshold) {
                    // Look for the opposite gradient peak within a reasonable distance
                    for (let j = i + minGapSize; j < Math.min(i + 60, endOffset); j++) {
                        if (absGradient[j] > gradThreshold && 
                            Math.sign(gradient[i]) !== Math.sign(gradient[j])) {
                            const splitY = box.y + i + Math.floor((j - i) / 2);
                            splits.push(splitY);
                            i = j + 10; // Skip ahead
                            break;
                        }
                    }
                }
            }
        }

        return splits;
    }

    /**
     * Simple moving average smoothing
     */
    _smoothArray(arr, radius) {
        const result = new Array(arr.length);
        for (let i = 0; i < arr.length; i++) {
            let sum = 0, count = 0;
            for (let j = Math.max(0, i - radius); j <= Math.min(arr.length - 1, i + radius); j++) {
                sum += arr[j]; count++;
            }
            result[i] = sum / count;
        }
        return result;
    }

    /**
     * Apply split points to a box, creating sub-boxes
     */
    _applySplits(box, splits, minArea) {
        const result = [];
        const allSplitPoints = [box.y, ...splits, box.y + box.height];
        
        for (let i = 0; i < allSplitPoints.length - 1; i++) {
            const subY = allSplitPoints[i];
            const subHeight = allSplitPoints[i + 1] - subY;
            
            if (subHeight > 0) {
                const subBox = {
                    x: box.x,
                    y: subY,
                    width: box.width,
                    height: subHeight,
                    pixelCount: Math.round(box.pixelCount * (subHeight / box.height))
                };
                
                // Only keep if meets minimum area
                if ((subBox.width * subBox.height) >= minArea) {
                    result.push(subBox);
                }
            }
        }
        
        return result.length > 0 ? result : [box];
    }

    /**
     * Sobel edge detection
     */
    _sobelEdges(data, width, height) {
        const result = new Float32Array(width * height);
        
        for (let y = 1; y < height - 1; y++) {
            for (let x = 1; x < width - 1; x++) {
                // Sobel kernels
                const gx = 
                    -data[(y-1)*width + (x-1)] + data[(y-1)*width + (x+1)] +
                    -2*data[y*width + (x-1)] + 2*data[y*width + (x+1)] +
                    -data[(y+1)*width + (x-1)] + data[(y+1)*width + (x+1)];
                    
                const gy = 
                    -data[(y-1)*width + (x-1)] - 2*data[(y-1)*width + x] - data[(y-1)*width + (x+1)] +
                    data[(y+1)*width + (x-1)] + 2*data[(y+1)*width + x] + data[(y+1)*width + (x+1)];
                
                result[y * width + x] = Math.sqrt(gx * gx + gy * gy);
            }
        }
        
        return result;
    }

    /**
     * Threshold edge magnitudes using adaptive percentile
     */
    _thresholdEdges(edges, width, height) {
        // Find the threshold using Otsu's method on edge magnitudes
        const maxVal = Math.max(...this._sample(edges, 10000));
        if (maxVal === 0) return new Uint8Array(width * height);

        // Use top 15% of edge values
        const sorted = Array.from(this._sample(edges, 50000)).sort((a, b) => a - b);
        const threshold = sorted[Math.floor(sorted.length * 0.85)] || maxVal * 0.3;

        const result = new Uint8Array(width * height);
        for (let i = 0; i < edges.length; i++) {
            result[i] = edges[i] >= threshold ? 1 : 0;
        }
        return result;
    }

    /**
     * Sample values from an array for statistics
     */
    _sample(arr, count) {
        if (arr.length <= count) return arr;
        const result = new Float32Array(count);
        const step = arr.length / count;
        for (let i = 0; i < count; i++) {
            result[i] = arr[Math.floor(i * step)];
        }
        return result;
    }

    /**
     * Remove regions connected to image border (background identification)
     */
    _removeBorderRegions(data, width, height) {
        const result = new Uint8Array(data);
        const visited = new Uint8Array(width * height);
        const queue = [];

        // Seed from all border foreground pixels
        for (let x = 0; x < width; x++) {
            if (data[x] === 1 && !visited[x]) {
                queue.push(x); visited[x] = 1;
            }
            const bi = (height-1)*width + x;
            if (data[bi] === 1 && !visited[bi]) {
                queue.push(bi); visited[bi] = 1;
            }
        }
        for (let y = 0; y < height; y++) {
            const li = y*width;
            if (data[li] === 1 && !visited[li]) {
                queue.push(li); visited[li] = 1;
            }
            const ri = y*width + width - 1;
            if (data[ri] === 1 && !visited[ri]) {
                queue.push(ri); visited[ri] = 1;
            }
        }

        // BFS flood fill
        let head = 0;
        while (head < queue.length) {
            const idx = queue[head++];
            result[idx] = 0; // Remove this pixel
            const x = idx % width;
            const y = Math.floor(idx / width);

            const neighbors = [];
            if (x > 0) neighbors.push(idx - 1);
            if (x < width - 1) neighbors.push(idx + 1);
            if (y > 0) neighbors.push(idx - width);
            if (y < height - 1) neighbors.push(idx + width);

            for (const ni of neighbors) {
                if (!visited[ni] && data[ni] === 1) {
                    visited[ni] = 1;
                    queue.push(ni);
                }
            }
        }

        return result;
    }

    /**
     * Get mask of ONLY border-connected foreground pixels.
     * Inverse of _removeBorderRegions: returns the pixels that WOULD be removed.
     * Used to identify background transparent regions.
     */
    _getBorderConnectedMask(data, width, height) {
        const result = new Uint8Array(width * height); // starts all 0
        const visited = new Uint8Array(width * height);
        const queue = [];

        // Seed from all border foreground pixels
        for (let x = 0; x < width; x++) {
            if (data[x] === 1 && !visited[x]) {
                queue.push(x); visited[x] = 1;
            }
            const bi = (height-1)*width + x;
            if (data[bi] === 1 && !visited[bi]) {
                queue.push(bi); visited[bi] = 1;
            }
        }
        for (let y = 0; y < height; y++) {
            const li = y*width;
            if (data[li] === 1 && !visited[li]) {
                queue.push(li); visited[li] = 1;
            }
            const ri = y*width + width - 1;
            if (data[ri] === 1 && !visited[ri]) {
                queue.push(ri); visited[ri] = 1;
            }
        }

        // BFS flood fill - mark border-connected pixels as 1
        let head = 0;
        while (head < queue.length) {
            const idx = queue[head++];
            result[idx] = 1; // Keep this pixel (it's border-connected)
            const x = idx % width;
            const y = Math.floor(idx / width);

            const neighbors = [];
            if (x > 0) neighbors.push(idx - 1);
            if (x < width - 1) neighbors.push(idx + 1);
            if (y > 0) neighbors.push(idx - width);
            if (y < height - 1) neighbors.push(idx + width);

            for (const ni of neighbors) {
                if (!visited[ni] && data[ni] === 1) {
                    visited[ni] = 1;
                    queue.push(ni);
                }
            }
        }

        return result;
    }

    // ===== Shared utilities =====

    _toGrayscale(pixels, width, height) {
        const gray = new Float32Array(width * height);
        for (let i = 0; i < width * height; i++) {
            const alpha = pixels[i * 4 + 3];
            if (alpha < 128) {
                // Transparent pixel: use mid-gray to avoid false edges
                gray[i] = 128;
            } else {
                const r = pixels[i * 4];
                const g = pixels[i * 4 + 1];
                const b = pixels[i * 4 + 2];
                gray[i] = 0.299 * r + 0.587 * g + 0.114 * b;
            }
        }
        return gray;
    }

    _gaussianBlur(data, width, height, radius) {
        let result = data;
        for (let pass = 0; pass < 2; pass++) {
            const temp = new Float32Array(result.length);
            const output = new Float32Array(result.length);
            for (let y = 0; y < height; y++) {
                for (let x = 0; x < width; x++) {
                    let sum = 0, count = 0;
                    for (let dx = -radius; dx <= radius; dx++) {
                        const nx = x + dx;
                        if (nx >= 0 && nx < width) { sum += result[y*width+nx]; count++; }
                    }
                    temp[y*width+x] = sum / count;
                }
            }
            for (let y = 0; y < height; y++) {
                for (let x = 0; x < width; x++) {
                    let sum = 0, count = 0;
                    for (let dy = -radius; dy <= radius; dy++) {
                        const ny = y + dy;
                        if (ny >= 0 && ny < height) { sum += temp[ny*width+x]; count++; }
                    }
                    output[y*width+x] = sum / count;
                }
            }
            result = output;
        }
        return result;
    }

    _threshold(data, width, height, thresh) {
        const result = new Uint8Array(width * height);
        for (let i = 0; i < data.length; i++) {
            result[i] = data[i] >= thresh ? 1 : 0;
        }
        return result;
    }

    /**
     * Morphological close with adaptive kernel
     */
    _morphClose(binary, width, height) {
        const kernelSize = Math.max(4, Math.round(Math.min(width, height) / 40));
        let result = this._dilate(binary, width, height, kernelSize);
        result = this._erode(result, width, height, kernelSize);
        // Second pass with smaller kernel
        const k2 = Math.max(2, Math.round(kernelSize / 2));
        result = this._dilate(result, width, height, k2);
        result = this._erode(result, width, height, k2);
        return result;
    }

    _dilate(data, width, height, radius) {
        const temp = new Uint8Array(data.length);
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                let found = false;
                const sx = Math.max(0, x - radius), ex = Math.min(width - 1, x + radius);
                for (let nx = sx; nx <= ex && !found; nx++) {
                    if (data[y*width+nx] === 1) found = true;
                }
                temp[y*width+x] = found ? 1 : 0;
            }
        }
        const result = new Uint8Array(data.length);
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                let found = false;
                const sy = Math.max(0, y - radius), ey = Math.min(height - 1, y + radius);
                for (let ny = sy; ny <= ey && !found; ny++) {
                    if (temp[ny*width+x] === 1) found = true;
                }
                result[y*width+x] = found ? 1 : 0;
            }
        }
        return result;
    }

    _erode(data, width, height, radius) {
        const temp = new Uint8Array(data.length);
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                let allSet = true;
                const sx = Math.max(0, x - radius), ex = Math.min(width - 1, x + radius);
                for (let nx = sx; nx <= ex && allSet; nx++) {
                    if (data[y*width+nx] === 0) allSet = false;
                }
                temp[y*width+x] = allSet ? 1 : 0;
            }
        }
        const result = new Uint8Array(data.length);
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                let allSet = true;
                const sy = Math.max(0, y - radius), ey = Math.min(height - 1, y + radius);
                for (let ny = sy; ny <= ey && allSet; ny++) {
                    if (temp[ny*width+x] === 0) allSet = false;
                }
                result[y*width+x] = allSet ? 1 : 0;
            }
        }
        return result;
    }

    _fillHoles(data, width, height) {
        const result = new Uint8Array(data.length);
        const visited = new Uint8Array(data.length);
        const queue = [];

        for (let x = 0; x < width; x++) {
            if (data[x] === 0 && !visited[x]) { queue.push(x); visited[x] = 1; }
            const bi = (height-1)*width+x;
            if (data[bi] === 0 && !visited[bi]) { queue.push(bi); visited[bi] = 1; }
        }
        for (let y = 0; y < height; y++) {
            const li = y*width;
            if (data[li] === 0 && !visited[li]) { queue.push(li); visited[li] = 1; }
            const ri = y*width+width-1;
            if (data[ri] === 0 && !visited[ri]) { queue.push(ri); visited[ri] = 1; }
        }

        let head = 0;
        while (head < queue.length) {
            const idx = queue[head++];
            const x = idx % width, y = Math.floor(idx / width);
            const neighbors = [];
            if (x > 0) neighbors.push(idx-1);
            if (x < width-1) neighbors.push(idx+1);
            if (y > 0) neighbors.push(idx-width);
            if (y < height-1) neighbors.push(idx+width);
            for (const ni of neighbors) {
                if (!visited[ni] && data[ni] === 0) { visited[ni] = 1; queue.push(ni); }
            }
        }

        for (let i = 0; i < data.length; i++) {
            result[i] = (data[i] === 1 || !visited[i]) ? 1 : 0;
        }
        return result;
    }

    _connectedComponents(data, width, height) {
        const labels = new Int32Array(width * height);
        const parent = [0];
        let nextLabel = 1;

        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const idx = y * width + x;
                if (data[idx] === 0) continue;
                const neighbors = [];
                if (x > 0 && labels[idx-1] > 0) neighbors.push(labels[idx-1]);
                if (y > 0 && labels[idx-width] > 0) neighbors.push(labels[idx-width]);
                if (x > 0 && y > 0 && labels[idx-width-1] > 0) neighbors.push(labels[idx-width-1]);
                if (x < width-1 && y > 0 && labels[idx-width+1] > 0) neighbors.push(labels[idx-width+1]);

                if (neighbors.length === 0) {
                    labels[idx] = nextLabel;
                    parent.push(nextLabel);
                    nextLabel++;
                } else {
                    const minLabel = Math.min(...neighbors);
                    labels[idx] = minLabel;
                    for (const n of neighbors) this._union(parent, minLabel, n);
                }
            }
        }

        const labelMap = {};
        let finalLabel = 0;
        for (let i = 0; i < labels.length; i++) {
            if (labels[i] > 0) {
                const root = this._find(parent, labels[i]);
                if (!(root in labelMap)) { finalLabel++; labelMap[root] = finalLabel; }
                labels[i] = labelMap[root];
            }
        }
        return { labels, numLabels: finalLabel };
    }

    _find(parent, x) {
        while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; }
        return x;
    }

    _union(parent, a, b) {
        const ra = this._find(parent, a), rb = this._find(parent, b);
        if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
    }

    _extractBoundingBoxes(labels, numLabels, width, height) {
        const boxes = new Array(numLabels + 1).fill(null).map(() => ({
            minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity, pixelCount: 0
        }));

        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const label = labels[y*width+x];
                if (label > 0) {
                    const b = boxes[label];
                    b.minX = Math.min(b.minX, x);
                    b.minY = Math.min(b.minY, y);
                    b.maxX = Math.max(b.maxX, x);
                    b.maxY = Math.max(b.maxY, y);
                    b.pixelCount++;
                }
            }
        }

        return boxes
            .filter(b => b.minX !== Infinity)
            .map(b => ({
                x: b.minX, y: b.minY,
                width: b.maxX - b.minX + 1,
                height: b.maxY - b.minY + 1,
                pixelCount: b.pixelCount
            }))
            .filter(b => {
                const ar = Math.max(b.width, b.height) / Math.min(b.width, b.height);
                return ar < 15;
            });
    }

    _mergeBoxes(boxes, distance) {
        if (boxes.length <= 1) return boxes;
        let merged = true;
        let result = [...boxes];
        while (merged) {
            merged = false;
            const newResult = [];
            const used = new Set();
            for (let i = 0; i < result.length; i++) {
                if (used.has(i)) continue;
                let cur = { ...result[i] };
                used.add(i);
                for (let j = i+1; j < result.length; j++) {
                    if (used.has(j)) continue;
                    if (this._shouldMerge(cur, result[j], distance)) {
                        cur = this._mergeTwo(cur, result[j]);
                        used.add(j);
                        merged = true;
                    }
                }
                newResult.push(cur);
            }
            result = newResult;
        }
        return result;
    }

    /**
     * For transparency mode: merge all border-touching (background) boxes into one.
     * Background transparent regions can be split into multiple disconnected parts
     * by the opaque frame crossing the image. This merges them into a single frame.
     */
    _mergeBackgroundBoxes(boxes, imgWidth, imgHeight) {
        const borderThreshold = Math.max(5, Math.round(Math.min(imgWidth, imgHeight) / 200));
        const bgBoxes = [];
        const interiorBoxes = [];

        for (const box of boxes) {
            const touchesBorder =
                box.x <= borderThreshold ||
                box.y <= borderThreshold ||
                (box.x + box.width) >= (imgWidth - borderThreshold) ||
                (box.y + box.height) >= (imgHeight - borderThreshold);

            if (touchesBorder) {
                bgBoxes.push(box);
            } else {
                interiorBoxes.push(box);
            }
        }

        // Nothing to merge if 0 or 1 background box
        if (bgBoxes.length <= 1) {
            return boxes;
        }

        // Merge all background boxes into one bounding box
        const minX = Math.min(...bgBoxes.map(b => b.x));
        const minY = Math.min(...bgBoxes.map(b => b.y));
        const maxX = Math.max(...bgBoxes.map(b => b.x + b.width));
        const maxY = Math.max(...bgBoxes.map(b => b.y + b.height));

        const mergedBg = {
            x: minX,
            y: minY,
            width: maxX - minX,
            height: maxY - minY,
            pixelCount: bgBoxes.reduce((sum, b) => sum + (b.pixelCount || 0), 0)
        };

        return [...interiorBoxes, mergedBg];
    }

    _shouldMerge(a, b, d) {
        return !(a.x+a.width+d < b.x || b.x+b.width+d < a.x ||
                 a.y+a.height+d < b.y || b.y+b.height+d < a.y);
    }

    _mergeTwo(a, b) {
        const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
        return {
            x, y,
            width: Math.max(a.x+a.width, b.x+b.width) - x,
            height: Math.max(a.y+a.height, b.y+b.height) - y
        };
    }

    _createBinaryImageData(binary, width, height) {
        const imageData = new ImageData(width, height);
        const pixels = imageData.data;
        for (let i = 0; i < binary.length; i++) {
            const val = binary[i] === 1 ? 255 : 0;
            pixels[i*4] = val;
            pixels[i*4+1] = val;
            pixels[i*4+2] = val;
            pixels[i*4+3] = 255;
        }
        return imageData;
    }
}

window.FrameDetector = FrameDetector;
