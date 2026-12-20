/* Cyber Royal Arcade: Mandatory Landscape Orientation on Mobile (iOS & Android)
   + Scaled PC Desktop Virtual Stage so every game screen matches PC layout. */
(() => {
    'use strict';

    const coarse = window.matchMedia('(pointer: coarse)');
    const ua = navigator.userAgent || '';
    const ios = /iPad|iPhone|iPod/i.test(ua) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const android = /Android/i.test(ua);
    const mobileUA = ios || android || /webOS|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(ua);

    const standalone = () =>
        window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

    const isMobileDevice = () => {
        const minViewport = Math.min(window.innerWidth || 9999, window.innerHeight || 9999);
        const minScreen = Math.min(window.screen?.width || 9999, window.screen?.height || 9999);
        return mobileUA || (coarse.matches && Math.min(minViewport, minScreen) <= 1024);
    };

    window.arcadeIsTouchDevice = coarse.matches || mobileUA;
    window.arcadeIsMobileGame = false;
    window.arcadeIsPortraitLocked = false;
    window.arcadeSafeInsets = { top: 0, right: 0, bottom: 0, left: 0 };

    // Probe element to read CSS env(safe-area-inset-*) in pixels on notched iOS/Android screens
    let safeAreaProbe = null;
    function ensureSafeAreaProbe() {
        if (safeAreaProbe || !document.body) return safeAreaProbe;
        safeAreaProbe = document.createElement('div');
        safeAreaProbe.setAttribute('aria-hidden', 'true');
        safeAreaProbe.style.cssText =
            'position:fixed;top:0;left:0;width:0;height:0;pointer-events:none;visibility:hidden;' +
            'padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);';
        document.body.appendChild(safeAreaProbe);
        return safeAreaProbe;
    }

    function readSafeInsets() {
        const probe = ensureSafeAreaProbe();
        if (!probe) return { top: 0, right: 0, bottom: 0, left: 0 };
        const cs = window.getComputedStyle(probe);
        return {
            top: parseFloat(cs.paddingTop) || 0,
            right: parseFloat(cs.paddingRight) || 0,
            bottom: parseFloat(cs.paddingBottom) || 0,
            left: parseFloat(cs.paddingLeft) || 0
        };
    }

    function viewportSize() {
        const vv = window.visualViewport;
        return {
            w: Math.max(1, Math.round(vv ? vv.width : window.innerWidth)),
            h: Math.max(1, Math.round(vv ? vv.height : window.innerHeight)),
            left: vv ? vv.offsetLeft : 0,
            top: vv ? vv.offsetTop : 0
        };
    }

    const fullscreenElement = () => document.fullscreenElement || document.webkitFullscreenElement;
    const canRequestNativeFullscreen = () =>
        !ios && Boolean(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen);

    function guideForIOS() {
        let popup = document.getElementById('arcadeFullscreenGuide');
        if (popup) {
            popup.remove();
            return;
        }
        popup = document.createElement('section');
        popup.id = 'arcadeFullscreenGuide';
        popup.setAttribute('role', 'dialog');
        popup.setAttribute('aria-modal', 'true');
        popup.setAttribute('aria-label', 'Hướng dẫn mở toàn màn hình trên iOS');
        popup.innerHTML = `<div class="arcade-guide-inner">
          <div class="arcade-guide-icon">📱</div>
          <h2>Chơi toàn màn hình trên iPhone / iPad</h2>
          <p>Trình duyệt trên iOS không cho phép ẩn thanh địa chỉ trực tiếp bằng nút bấm.</p>
          <p>Để chơi toàn màn hình chuẩn như ứng dụng: nhấn nút <strong>Chia sẻ</strong> (biểu tượng mũi tên lên) → chọn <strong>Thêm vào Màn hình chính</strong> → nhấn <strong>Thêm</strong>, sau đó mở game từ màn hình chính và xoay ngang máy.</p>
          <button type="button" id="arcadeCloseGuide">Đã hiểu</button>
        </div>`;
        document.body.appendChild(popup);
        popup.querySelector('button').addEventListener('click', () => popup.remove());
        popup.addEventListener('click', (e) => {
            if (e.target === popup) popup.remove();
        });
    }

    async function requestLandscapeFullscreen() {
        try {
            if (!fullscreenElement()) {
                if (document.documentElement.requestFullscreen) {
                    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
                } else if (document.documentElement.webkitRequestFullscreen && !ios) {
                    await document.documentElement.webkitRequestFullscreen();
                } else if (ios) {
                    if (standalone()) {
                        window.alert('Game đang mở ở chế độ toàn màn hình. Hãy xoay ngang thiết bị để chơi.');
                    } else {
                        guideForIOS();
                    }
                    return;
                }
            }
            if (screen.orientation && screen.orientation.lock) {
                try {
                    await screen.orientation.lock('landscape');
                } catch (_) {
                    /* Some browsers disallow programmatic orientation lock without PWA/fullscreen */
                }
            }
        } catch (_) {
            if (ios) guideForIOS();
        } finally {
            previousSignature = '';
            fitStage();
        }
    }

    let rotateOverlayEl = null;
    function ensureRotateOverlay() {
        if (rotateOverlayEl || !document.body) return rotateOverlayEl;
        rotateOverlayEl = document.createElement('section');
        rotateOverlayEl.id = 'arcadeRotateOverlay';
        rotateOverlayEl.setAttribute('role', 'dialog');
        rotateOverlayEl.setAttribute('aria-modal', 'true');
        rotateOverlayEl.setAttribute('aria-label', 'Yêu cầu xoay ngang màn hình');

        const tipHtml = ios
            ? `<strong>Hướng dẫn iPhone / iPad:</strong> Mở Trung tâm điều khiển, tắt <strong>Khóa hướng dọc 🔒</strong> rồi xoay ngang điện thoại để vào giao diện chuẩn PC.`
            : `<strong>Hướng dẫn Android:</strong> Bật <strong>Tự động xoay</strong> trên thanh thông báo rồi xoay ngang điện thoại, hoặc nhấn nút bên dưới.`;

        const actionBtnHtml = canRequestNativeFullscreen()
            ? `<button type="button" class="arcade-rotate-action-btn" id="arcadeForceLandscapeBtn">🔄 XOAY NGANG &amp; TOÀN MÀN HÌNH</button>`
            : (ios && !standalone()
                ? `<button type="button" class="arcade-rotate-sub-btn" id="arcadeIosGuideFromLockBtn">📱 Mẹo ẩn thanh công cụ Safari toàn màn hình</button>`
                : '');

        rotateOverlayEl.innerHTML = `
          <div class="arcade-rotate-card">
            <span class="arcade-rotate-badge">CYBER ROYAL ARCADE • PC MODE</span>
            <div class="arcade-phone-stage" aria-hidden="true">
              <div class="arcade-phone-device"></div>
            </div>
            <h2 class="arcade-rotate-title">Xoay ngang màn hình để chơi</h2>
            <p class="arcade-rotate-desc">
              Game chỉ hoạt động ở chế độ <strong>màn hình ngang</strong> trên cả iOS và Android để hiển thị đầy đủ giao diện như trên PC.
            </p>
            <div class="arcade-rotate-tip">${tipHtml}</div>
            ${actionBtnHtml}
          </div>
        `;
        document.body.appendChild(rotateOverlayEl);

        const forceBtn = rotateOverlayEl.querySelector('#arcadeForceLandscapeBtn');
        if (forceBtn) {
            forceBtn.addEventListener('click', (e) => {
                e.preventDefault();
                requestLandscapeFullscreen();
            });
        }
        const iosBtn = rotateOverlayEl.querySelector('#arcadeIosGuideFromLockBtn');
        if (iosBtn) {
            iosBtn.addEventListener('click', (e) => {
                e.preventDefault();
                guideForIOS();
            });
        }
        return rotateOverlayEl;
    }

    function getStage() {
        return document.getElementById('gameStage');
    }

    let previousSignature = '';

    function isTypingInField() {
        const el = document.activeElement;
        if (!el) return false;
        const tag = (el.tagName || '').toUpperCase();
        return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    }

    function syncKeyboardClass(active) {
        const root = document.documentElement;
        if (active) {
            root.classList.add('arcade-keyboard-open');
        } else {
            root.classList.remove('arcade-keyboard-open');
        }
    }

    function fitStage() {
        const stage = getStage();
        const { w, h, left, top } = viewportSize();
        const mobile = isMobileDevice();
        const typing = isTypingInField();
        const isAuthPage = Boolean(document.body && document.body.classList.contains('auth-page'));

        syncKeyboardClass(mobile && typing);

        // Trên Android, khi bàn phím ảo mở ở màn ngang không khoá xoay hoặc thu nhỏ sân chơi làm che mất nút Đăng nhập / Đăng ký
        if (mobile && typing && (isAuthPage || (w >= h && document.documentElement.classList.contains('arcade-pc-landscape')))) {
            if (isAuthPage) {
                document.documentElement.classList.remove('arcade-portrait-locked');
                if (stage) {
                    stage.style.width = '';
                    stage.style.height = '';
                    stage.style.transform = '';
                }
            }
            return;
        }
        const portraitLocked = mobile && h > w;
        const insets = mobile ? readSafeInsets() : { top: 0, right: 0, bottom: 0, left: 0 };

        if (mobile) {
            ensureRotateOverlay();
        }

        const root = document.documentElement;
        const signature = [
            w, h, Math.round(left), Math.round(top),
            mobile ? 1 : 0, portraitLocked ? 1 : 0,
            Math.round(insets.top), Math.round(insets.right),
            Math.round(insets.bottom), Math.round(insets.left)
        ].join('/');

        if (signature === previousSignature) return;
        previousSignature = signature;

        window.arcadeIsTouchDevice = coarse.matches || mobileUA;
        window.arcadeIsMobileGame = mobile;
        const wasLocked = window.arcadeIsPortraitLocked;
        window.arcadeIsPortraitLocked = portraitLocked;

        if (portraitLocked) {
            root.classList.add('arcade-portrait-locked');
            root.classList.remove('arcade-pc-landscape', 'arcade-wide-pc', 'arcade-mobile-playing');
            if (stage) {
                stage.style.width = `${Number(stage.dataset.pcWidth) || 1280}px`;
                stage.style.height = `${Number(stage.dataset.pcHeight) || 700}px`;
            }
            if (!wasLocked) {
                window.dispatchEvent(new Event('arcadeorientationlock'));
            }
            return;
        }

        root.classList.remove('arcade-portrait-locked');

        if (!stage) return;

        if (!mobile) {
            // Desktop / Laptop PC: native unscaled PC rendering
            root.classList.remove('arcade-pc-landscape', 'arcade-wide-pc', 'arcade-mobile-playing');
            stage.style.width = '';
            stage.style.height = '';
            stage.style.transform = '';
            stage.style.removeProperty('--arcade-safe-top');
            stage.style.removeProperty('--arcade-safe-right');
            stage.style.removeProperty('--arcade-safe-bottom');
            stage.style.removeProperty('--arcade-safe-left');
            stage.dataset.scale = '1';
            stage.dataset.rotated = 'false';
            window.arcadeSafeInsets = { top: 0, right: 0, bottom: 0, left: 0 };
            window.dispatchEvent(new Event('arcadestagechange'));
            return;
        }

        // Mobile / Tablet in Landscape: scale virtual PC desktop stage to fill viewport 100%
        root.classList.add('arcade-pc-landscape', 'arcade-mobile-playing');

        const minPcW = Number(stage.dataset.pcWidth) || 1280;
        const minPcH = Number(stage.dataset.pcHeight) || 700;

        const safeHoriz = insets.left + insets.right;
        const safeVert = insets.top + Math.min(insets.bottom, 14);
        const usableW = Math.max(1, w - safeHoriz);
        const usableH = Math.max(1, h - safeVert);

        let scale = Math.min(1, usableW / minPcW, usableH / minPcH);
        let worldW = Math.round(w / scale);
        let worldH = Math.round(h / scale);

        const applyStageBox = (s, ww, wh) => {
            const sTop = Math.round(insets.top / s);
            const sRight = Math.round(insets.right / s);
            const sBottom = Math.round(Math.min(insets.bottom, 14) / s);
            const sLeft = Math.round(insets.left / s);

            stage.style.setProperty('--arcade-safe-top', `${sTop}px`);
            stage.style.setProperty('--arcade-safe-right', `${sRight}px`);
            stage.style.setProperty('--arcade-safe-bottom', `${sBottom}px`);
            stage.style.setProperty('--arcade-safe-left', `${sLeft}px`);
            window.arcadeSafeInsets = { top: sTop, right: sRight, bottom: sBottom, left: sLeft };

            root.classList.toggle('arcade-wide-pc', (ww - sLeft - sRight) >= 1520);

            stage.style.width = `${ww}px`;
            stage.style.height = `${wh}px`;
            stage.dataset.scale = String(s);
            stage.dataset.rotated = 'false';

            const tx = left + (w - ww * s) / 2;
            const ty = top + (h - wh * s) / 2;
            stage.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${s})`;
        };

        applyStageBox(scale, worldW, worldH);

        // Auto-fit check for UI stages (Đỏ Đen, Sảnh Chờ, Trang Chủ):
        // If actual rendered PC DOM height slightly exceeds worldH (e.g. due to OS font metrics),
        // refine scale so 100% of the PC UI fits without clipping or scrolling.
        if (stage.classList.contains('arcade-ui-stage')) {
            const actualContentH = stage.scrollHeight;
            if (actualContentH > worldH + 2) {
                const padVert = window.arcadeSafeInsets.top + window.arcadeSafeInsets.bottom;
                const innerNeededH = Math.max(minPcH, actualContentH - padVert);
                scale = Math.min(1, usableW / minPcW, usableH / innerNeededH);
                worldW = Math.round(w / scale);
                worldH = Math.round(h / scale);
                applyStageBox(scale, worldW, worldH);
            }
        }

        window.dispatchEvent(new Event('arcadestagechange'));
    }

    window.arcadeFitGame = () => {
        previousSignature = '';
        fitStage();
    };

    window.arcadeToGame = (clientX, clientY) => {
        const stage = getStage();
        if (!stage) return { x: clientX, y: clientY };
        const rect = stage.getBoundingClientRect();
        const scale = Number(stage.dataset.scale) || 1;
        return {
            x: (clientX - rect.left) / scale,
            y: (clientY - rect.top) / scale
        };
    };

    function scheduleFit() {
        previousSignature = '';
        fitStage();
        requestAnimationFrame(() => {
            previousSignature = '';
            fitStage();
        });
    }

    fitStage();
    window.addEventListener('DOMContentLoaded', scheduleFit, { once: true });
    window.addEventListener('load', scheduleFit, { once: true });
    window.addEventListener('resize', fitStage, { passive: true });
    document.addEventListener('focusin', (e) => {
        if (!isMobileDevice()) return;
        const t = e.target;
        const tag = t && t.tagName ? t.tagName.toUpperCase() : '';
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
            syncKeyboardClass(true);
            const isAuthPage = Boolean(document.body && document.body.classList.contains('auth-page'));
            if (isAuthPage) {
                previousSignature = '';
                fitStage();
            }
            setTimeout(() => {
                try { t.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) {}
            }, 180);
        }
    }, { passive: true });
    document.addEventListener('focusout', () => {
        setTimeout(() => {
            if (!isTypingInField()) {
                syncKeyboardClass(false);
                previousSignature = '';
                fitStage();
            }
        }, 220);
    }, { passive: true });

    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', fitStage, { passive: true });
        window.visualViewport.addEventListener('scroll', fitStage, { passive: true });
    }

    window.addEventListener('orientationchange', () => {
        scheduleFit();
        setTimeout(() => { previousSignature = ''; fitStage(); }, 120);
        setTimeout(() => { previousSignature = ''; fitStage(); }, 320);
    }, { passive: true });

    function bindFullscreenButton() {
        const fullBtn = document.getElementById('arcadeFullscreenBtn');
        if (!fullBtn || fullBtn.dataset.arcadeBound === 'true') return;
        fullBtn.dataset.arcadeBound = 'true';

        const syncBtn = () => {
            const full = Boolean(fullscreenElement());
            fullBtn.textContent = full ? '🗗 Thu nhỏ' : '⛶ Phóng to';
            fullBtn.setAttribute('aria-label', full ? 'Thoát chế độ toàn màn hình' : 'Mở chế độ toàn màn hình');
            fullBtn.setAttribute('aria-pressed', String(full));
            previousSignature = '';
            fitStage();
        };

        fullBtn.addEventListener('click', async (e) => {
            e.preventDefault();
            e.stopPropagation();
            try {
                if (fullscreenElement()) {
                    if (document.exitFullscreen) await document.exitFullscreen();
                    else if (document.webkitExitFullscreen) await document.webkitExitFullscreen();
                } else if (document.documentElement.requestFullscreen) {
                    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
                    if (isMobileDevice() && screen.orientation && screen.orientation.lock) {
                        try { await screen.orientation.lock('landscape'); } catch (_) {}
                    }
                } else if (document.documentElement.webkitRequestFullscreen && !ios) {
                    await document.documentElement.webkitRequestFullscreen();
                } else if (ios) {
                    if (standalone()) {
                        window.alert('Game đang mở ở chế độ ứng dụng toàn màn hình. Vuốt lên từ cạnh dưới để về màn hình chính.');
                    } else {
                        guideForIOS();
                    }
                } else {
                    window.alert('Trình duyệt chưa hỗ trợ toàn màn hình. Hãy thử Chrome trên Android hoặc PC.');
                }
            } catch (_) {
                if (ios) guideForIOS();
                else window.alert('Không thể bật toàn màn hình. Hãy thử mở bằng Chrome và nhấn lại.');
            } finally {
                syncBtn();
            }
        });

        document.addEventListener('fullscreenchange', syncBtn);
        document.addEventListener('webkitfullscreenchange', syncBtn);
    }

    bindFullscreenButton();
    window.addEventListener('DOMContentLoaded', bindFullscreenButton, { once: true });

    // Service Worker registration on HTTPS (e.g. GitHub Pages)
    if ('serviceWorker' in navigator && location.protocol === 'https:') {
        window.addEventListener('load', () => {
            navigator.serviceWorker.register('./sw.js').catch(() => {});
        }, { once: true });
    }
})();
