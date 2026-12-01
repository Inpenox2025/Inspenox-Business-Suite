/**
 * Inspenox Business Suite - Smart Ads Controller (3-Step Wizard + Auto-WABA Facebook Connect)
 */
(function () {
    function escapeHTML(str) {
        if (typeof window.escapeHtml === 'function') return window.escapeHtml(str);
        if (str === null || str === undefined) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }
    window.escapeHTML = escapeHTML;

    const PACKAGES = {
        starter: { id: 'starter', name: 'Starter', total: 2999, days: 7, daily: 428 },
        growth: { id: 'growth', name: 'Growth', total: 6999, days: 17, daily: 412 },
        pro: { id: 'pro', name: 'Pro', total: 11999, days: 30, daily: 400 }
    };

    const STEP_TITLES = {
        1: 'Select Ads Package',
        2: 'Select Media',
        3: 'Set Target Audience & Location'
    };

    let adsList = [];
    let adsAssets = null;
    let currentTab = 'dashboard';
    let currentAdStep = 1;
    let activeDetailAd = null;
    let activeDetailPlatforms = null;
    let currentDetailPlatform = 'facebook';
    let extendState = { id: null, days: 7, budget: 2999 };
    let selectedFbUserToken = null;
    let selectedFbUser = null;
    let selectedFbPage = null;
    let discoveredPages = [];
    let discoveredAdAccounts = [];
    let discoveredWabaNumbers = [];
    let pickerMediaItems = [];

    let currentAdForm = createDefaultForm();

    function createDefaultForm() {
        return {
            name: '',
            package_id: 'growth',
            package_name: 'Growth',
            duration_days: 17,
            total_budget: 6999,
            daily_budget: 412,
            ad_account_id: '',
            page_id: '',
            page_name: '',
            instagram_actor_id: '',
            destination_type: 'WHATSAPP',
            whatsapp_phone_number: '',
            whatsapp_phone_number_id: '',
            headline: 'Chat with us on WhatsApp',
            primary_text: 'Get verified products & instant support directly on WhatsApp. Tap below to message us now!',
            icebreaker_message: 'Hi, I saw your ad on Facebook/Instagram and want to know more!',
            media_url: '',
            media_type: 'image',
            custom_design_requested: false,
            custom_design_notes: '',
            currency: 'INR',
            placements: ['facebook_feed', 'instagram_feed'],
            targeting: {
                country: 'IN',
                pan_india: true,
                target_areas: [],
                age_min: 18,
                age_max: 65,
                gender: 'ALL',
                interests: ''
            }
        };
    }

    function getActiveCompanyId() {
        try {
            const urlCoId = new URLSearchParams(window.location.search || '').get('company_id');
            if (urlCoId && urlCoId !== 'default' && urlCoId !== 'parent' && /^\d+$/.test(urlCoId.trim())) {
                return urlCoId.trim();
            }
            if (typeof window.getCompanyId === 'function') {
                const cid = window.getCompanyId();
                if (cid && cid !== 'default' && cid !== 'parent') return String(cid);
            }
            const coId = localStorage.getItem('inspenox_company_id');
            if (coId && coId !== 'default' && coId !== 'parent') return coId;
            const u = JSON.parse(localStorage.getItem('inspenox_user') || localStorage.getItem('induio_user') || '{}');
            if (u.company_id && String(u.company_id) !== 'default' && String(u.company_id) !== 'parent') return String(u.company_id);
        } catch (e) {}
        return '1';
    }

    function toast(msg, type = 'info') {
        if (typeof window.showToast === 'function') {
            window.showToast(msg, type);
        } else if (typeof window.showModal === 'function' && type === 'error') {
            window.showModal('Smart Ads', msg);
        } else {
            console.log(`[SmartAds ${type}]`, msg);
        }
    }

    let smartConfirmCallback = null;

    function resolveButtonEl(btnOrId) {
        if (!btnOrId) return null;
        if (typeof btnOrId === 'string') return document.getElementById(btnOrId);
        return btnOrId && btnOrId.nodeType === 1 ? btnOrId : null;
    }

    function setButtonLoading(btnOrId, isLoading, loadingLabel = 'Processing...') {
        const el = resolveButtonEl(btnOrId);
        if (!el) return;
        if (isLoading) {
            if (el.dataset.origHtml === undefined) {
                el.dataset.origHtml = el.innerHTML;
                el.dataset.origDisabled = el.disabled ? '1' : '0';
            }
            el.disabled = true;
            el.classList.add('smart-btn-loading');
            el.innerHTML = `<span class="smart-spinner"></span><span>${escapeHTML(loadingLabel)}</span>`;
        } else {
            if (el.dataset.origHtml !== undefined) {
                el.innerHTML = el.dataset.origHtml;
                el.disabled = el.dataset.origDisabled === '1';
                delete el.dataset.origHtml;
                delete el.dataset.origDisabled;
            } else {
                el.disabled = false;
            }
            el.classList.remove('smart-btn-loading');
        }
    }

    async function withButtonLoading(btnOrId, loadingLabel, asyncFn) {
        setButtonLoading(btnOrId, true, loadingLabel);
        try {
            return await asyncFn();
        } finally {
            setButtonLoading(btnOrId, false);
        }
    }

    function showSmartConfirm({ title = 'Confirm Action', message = 'Are you sure?', icon = '🗑️', confirmText = 'Confirm', confirmClass = 'btn danger', loadingText = 'Processing...', onConfirm }) {
        setText('smart-confirm-icon', icon);
        setText('smart-confirm-title', title);
        setText('smart-confirm-message', message);
        const okBtn = document.getElementById('smart-confirm-ok-btn');
        if (okBtn) {
            okBtn.className = confirmClass;
            okBtn.textContent = confirmText;
            delete okBtn.dataset.origHtml;
            okBtn.disabled = false;
            okBtn.classList.remove('smart-btn-loading');
        }
        smartConfirmCallback = async () => {
            await withButtonLoading('smart-confirm-ok-btn', loadingText, async () => {
                if (typeof onConfirm === 'function') await onConfirm();
            });
            closeSmartModal('smart-confirm-modal');
            smartConfirmCallback = null;
        };
        openSmartModal('smart-confirm-modal');
    }

    function cancelSmartConfirm() {
        smartConfirmCallback = null;
        closeSmartModal('smart-confirm-modal');
    }
    window.cancelSmartConfirm = cancelSmartConfirm;

    async function confirmSmartConfirm() {
        if (typeof smartConfirmCallback === 'function') {
            await smartConfirmCallback();
        } else {
            closeSmartModal('smart-confirm-modal');
        }
    }
    window.confirmSmartConfirm = confirmSmartConfirm;

    function openSmartModal(id) {
        const el = document.getElementById(id);
        if (el) {
            el.classList.remove('hidden');
            el.style.display = 'flex';
        }
    }

    function closeSmartModal(id) {
        const el = document.getElementById(id);
        if (el) {
            el.classList.add('hidden');
            el.style.display = 'none';
        }
    }
    window.closeSmartModal = closeSmartModal;

    // =========================================================================
    // 1. TAB SWITCHER & LOAD ADS + AUTO WABA ASSETS
    // =========================================================================
    function switchAdTab(tab) {
        currentTab = tab;
        const panels = ['dashboard', 'create', 'integrations', 'detail'];
        panels.forEach(p => {
            const el = document.getElementById(`ads-panel-${p}`);
            if (el) el.style.display = (p === tab) ? 'block' : 'none';
            const btn = document.getElementById(`ads-tab-btn-${p}`);
            if (btn) btn.classList.toggle('active', p === tab);
        });

        if (tab === 'create') {
            renderWizardLinkedStrip();
            renderWizardBillingSummary();
        }
    }
    window.switchAdTab = switchAdTab;

    async function loadAds(triggerBtn = null) {
        const refreshEl = triggerBtn || document.getElementById('btn-refresh-ads');
        setButtonLoading(refreshEl, true, 'Refreshing...');
        const coId = getActiveCompanyId();
        const grid = document.getElementById('ads-cards-grid');
        if (grid) {
            grid.innerHTML = `<div style="grid-column:1/-1; text-align:center; padding:2.5rem; color:var(--text-muted);"><span class="smart-spinner" style="width:22px;height:22px;display:block;margin:0 auto 0.65rem auto;"></span>Loading Meta Ads &amp; account integration...</div>`;
        }

        try {
            const [listRes, assetsRes] = await Promise.all([
                apiFetch(`/api/ads?company_id=${coId}`),
                apiFetch(`/api/ads?action=assets&company_id=${coId}`)
            ]);

            if (assetsRes && assetsRes.ok) {
                const assetsData = await assetsRes.json();
                if (assetsData && assetsData.success) {
                    adsAssets = assetsData;
                    applyAutoIntegrationDefaults(assetsData);
                    renderIntegrationViews();
                }
            }

            const data = await listRes.json();
            if (data && data.success) {
                adsList = data.ads || [];
                window.adsList = adsList;
                const s = data.summary || {};

                setText('ad-metric-campaigns', String(s.total_campaigns ?? adsList.length));
                setText('ad-metric-views', Number(s.total_impressions || 0).toLocaleString('en-IN'));
                setText('ad-metric-clicks', Number(s.total_clicks || 0).toLocaleString('en-IN'));
                setText('ad-metric-spend', `₹${Number(s.total_spend || 0).toLocaleString('en-IN')}`);
                setText('ad-metric-leads', `${Number(s.total_inbound_leads || 0).toLocaleString('en-IN')} leads`);
                setText('ad-metric-converted', `${s.total_sales_converted || 0} (${s.overall_conversion_rate || 0}%)`);
                setText('ad-metric-roas', `${s.overall_roas || 0}x ROAS`);

                renderAdsCards(adsList);
            } else if (grid) {
                grid.innerHTML = `<div style="grid-column:1/-1; padding:1.5rem; color:var(--error);">Failed to load ads: ${escapeHTML(data?.error || 'Server error')}</div>`;
            }
        } catch (err) {
            console.error('loadAds error:', err);
            if (grid) {
                grid.innerHTML = `<div style="grid-column:1/-1; padding:1.5rem; color:var(--error);">Error connecting to Smart Ads API: ${escapeHTML(err.message)}</div>`;
            }
        } finally {
            setButtonLoading(refreshEl, false);
        }
    }
    window.loadAds = loadAds;

    function setText(id, val) {
        const el = document.getElementById(id);
        if (el) el.textContent = val;
    }

    function getAvailableWabaNumbers() {
        const merged = [];
        const seen = new Set();
        [...(discoveredWabaNumbers || []), ...(adsAssets?.waba_numbers || [])].forEach(w => {
            if (!w) return;
            const phone = String(w.display_phone_number || '').trim();
            if (!phone) return;
            if (seen.has(phone)) return;
            seen.add(phone);
            merged.push(w);
        });
        return merged;
    }

    function applyAutoIntegrationDefaults(assets) {
        if (!assets) return;
        const integ = assets.integration || {};
        currentAdForm.ad_account_id = integ.ad_account_id || (assets.ad_accounts?.[0]?.id) || 'act_default';
        currentAdForm.page_id = integ.page_id || '';
        currentAdForm.page_name = integ.page_name || '';
        currentAdForm.instagram_actor_id = integ.instagram_actor_id || '';
        currentAdForm.whatsapp_phone_number = integ.whatsapp_phone || '';
        currentAdForm.whatsapp_phone_number_id = integ.whatsapp_phone ? (integ.whatsapp_phone_number_id || '') : '';
        discoveredPages = (assets.pages || []).filter(p => p && p.id && p.id !== 'page_default' && !String(p.id).startsWith('waba_auto_'));
    }

    async function switchActiveWabaNumber(selectedPhone, triggerEl = null) {
        if (!selectedPhone) return;
        const allWabas = getAvailableWabaNumbers();
        const match = allWabas.find(w => w.display_phone_number === selectedPhone);
        currentAdForm.whatsapp_phone_number = selectedPhone;
        if (match && match.phone_number_id) {
            currentAdForm.whatsapp_phone_number_id = match.phone_number_id;
        }
        if (triggerEl) triggerEl.disabled = true;
        try {
            const res = await apiFetch('/api/ads?action=switch-waba', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    company_id: getActiveCompanyId(),
                    whatsapp_phone: selectedPhone,
                    whatsapp_phone_number_id: match?.phone_number_id || null
                })
            });
            const data = await res.json();
            if (data.success) {
                if (adsAssets && adsAssets.integration) {
                    adsAssets.integration.whatsapp_phone = data.whatsapp_phone;
                    if (match?.phone_number_id) adsAssets.integration.whatsapp_phone_number_id = match.phone_number_id;
                }
                renderIntegrationViews();
                toast(`Active WhatsApp switched to ${data.whatsapp_phone}`, 'success');
            }
        } catch (err) {
            toast('Error switching WABA number: ' + err.message, 'error');
        } finally {
            if (triggerEl) triggerEl.disabled = false;
        }
    }
    window.switchActiveWabaNumber = switchActiveWabaNumber;

    async function switchActiveAdAccount(adAccountId, triggerEl = null) {
        if (!adAccountId) return;
        const allAccounts = (discoveredAdAccounts && discoveredAdAccounts.length > 0 ? discoveredAdAccounts : (adsAssets?.ad_accounts || []))
            .filter(a => a && a.id && a.id !== 'act_default');
        const match = allAccounts.find(a => a.id === adAccountId);
        currentAdForm.ad_account_id = adAccountId;
        if (triggerEl) triggerEl.disabled = true;
        try {
            const res = await apiFetch('/api/ads?action=switch-ad-account', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    company_id: getActiveCompanyId(),
                    ad_account_id: adAccountId
                })
            });
            const data = await res.json();
            if (data.success) {
                if (adsAssets) {
                    adsAssets.meta_billing_url = data.meta_billing_url || adsAssets.meta_billing_url;
                    if (adsAssets.integration) {
                        adsAssets.integration.ad_account_id = data.ad_account_id;
                        adsAssets.integration.meta_billing_url = data.meta_billing_url;
                        if (match) {
                            adsAssets.integration.ad_account_name = match.name;
                            adsAssets.integration.ad_account_currency = match.currency || 'INR';
                            adsAssets.integration.ad_account_has_payment = Boolean(match.has_funding || match.has_payment_method);
                            adsAssets.integration.ad_account_funding_display = match.funding_display || null;
                        }
                    }
                }
                renderIntegrationViews();
                renderWizardBillingSummary();
                toast(`Meta Ad Account switched to ${match?.name || data.ad_account_id}`, 'success');
            } else {
                toast(data.error || 'Failed to switch Ad Account', 'error');
            }
        } catch (err) {
            toast('Error switching Ad Account: ' + err.message, 'error');
        } finally {
            if (triggerEl) triggerEl.disabled = false;
        }
    }
    window.switchActiveAdAccount = switchActiveAdAccount;

    async function refreshAdBillingStatus(triggerBtn = null) {
        await withButtonLoading(triggerBtn || 'btn-refresh-billing-status', 'Checking...', async () => {
            await loadAds();
        });
        const hasPay = Boolean(adsAssets?.integration?.ad_account_has_payment || adsAssets?.has_payment_method);
        toast(
            hasPay
                ? 'Meta Ad Account payment method verified and ready!'
                : 'No active payment method detected yet on Meta. Click "Pay Meta Directly" to add Card / UPI / Funds.',
            hasPay ? 'success' : 'info'
        );
    }
    window.refreshAdBillingStatus = refreshAdBillingStatus;

    function getMetaBillingUrl() {
        const assets = adsAssets || {};
        const integ = assets.integration || {};
        if (integ.meta_billing_url || assets.meta_billing_url) {
            return integ.meta_billing_url || assets.meta_billing_url;
        }
        const actId = String(currentAdForm.ad_account_id || integ.ad_account_id || '').replace(/^act_/, '').trim();
        return (actId && actId !== 'default')
            ? `https://business.facebook.com/billing_hub/payment_settings?asset_id=${encodeURIComponent(actId)}`
            : 'https://business.facebook.com/latest/billing_hub/';
    }

    function renderWizardBillingSummary() {
        const box = document.getElementById('wizard-billing-summary-card');
        if (!box) return;
        const integ = adsAssets?.integration || {};
        const accId = currentAdForm.ad_account_id || integ.ad_account_id || '';
        const hasRealAcc = Boolean(accId && accId !== 'act_default');
        const hasPay = Boolean(integ.ad_account_has_payment || adsAssets?.has_payment_method);
        const total = Number(currentAdForm.total_budget || 0).toLocaleString('en-IN');
        const daily = Number(currentAdForm.daily_budget || 0).toLocaleString('en-IN');
        const days = Number(currentAdForm.duration_days || 17);
        const billingUrl = getMetaBillingUrl();

        box.innerHTML = `
            <div style="font-size:0.78rem; font-weight:800; color:var(--text-muted); margin-bottom:0.45rem;">
                💳 DIRECT META BILLING (0% COMMISSION)
            </div>
            <div style="font-size:0.86rem; font-weight:700; color:var(--text-main);">
                Budget: ₹${total} <span style="font-weight:500; color:var(--text-muted); font-size:0.76rem;">(₹${daily}/day × ${days} days)</span>
            </div>
            <div style="font-size:0.76rem; color:var(--text-muted); margin-top:0.35rem; line-height:1.45;">
                Ad Account: <b>${escapeHTML(hasRealAcc ? (integ.ad_account_name || accId) : 'Will link via Facebook Account')}</b>
                <br>Payment Status: <b style="color:${hasRealAcc ? (hasPay ? '#10b981' : '#f59e0b') : 'var(--text-muted)'};">
                    ${hasRealAcc ? (hasPay ? (integ.ad_account_funding_display || 'Payment Method Ready') : 'Add Card / UPI / Funds on Meta') : 'Connect Facebook Ad Account'}
                </b>
            </div>
            <div style="margin-top:0.65rem; display:flex; gap:0.45rem; flex-wrap:wrap;">
                <a href="${escapeHTML(billingUrl)}" target="_blank" rel="noopener noreferrer" class="btn secondary sm" style="text-decoration:none; font-size:0.75rem;">
                    💳 Pay / Add Funds on Meta ↗
                </a>
            </div>
        `;
    }

    function renderIntegrationViews() {
        const assets = adsAssets || {};
        const integ = assets.integration || {};
        const isConnected = Boolean(integ.is_connected && integ.page_id && !String(integ.page_id).startsWith('waba_auto_') && integ.page_id !== 'page_default');
        const wabaList = getAvailableWabaNumbers();
        const linkedWaPhone = integ.whatsapp_phone || '';
        const suggestedWaPhone = integ.suggested_waba_phone || wabaList[0]?.display_phone_number || '';

        // 1. Topbar badge
        const badge = document.getElementById('smart-ads-connection-badge');
        if (badge) {
            if (isConnected) {
                badge.classList.remove('pending');
                badge.textContent = `✅ Page: ${integ.page_name || 'Connected'} • ${linkedWaPhone || 'WhatsApp Not Linked'}`;
            } else if (assets.waba_active && suggestedWaPhone) {
                badge.classList.add('pending');
                badge.textContent = `⚡ WABA Ready (${suggestedWaPhone}) • Link Facebook Page`;
            } else {
                badge.classList.add('pending');
                badge.textContent = '⚡ Connect Facebook Page';
            }
        }

        // 2. Dashboard status banner
        const dashBanner = document.getElementById('ads-auto-status-banner');
        if (dashBanner) {
            if (isConnected) {
                dashBanner.innerHTML = `
                    <div style="display:flex; align-items:center; justify-content:space-between; gap:0.75rem; flex-wrap:wrap; padding:0.75rem 1rem; border-radius:10px; background:rgba(16,185,129,0.08); border:1px solid rgba(16,185,129,0.28); font-size:0.82rem;">
                        <div>
                            <strong style="color:#10b981;">✅ Facebook Page Connected:</strong>
                            <span>${escapeHTML(integ.page_name || '')} ${linkedWaPhone
                                ? `&bull; WhatsApp: <b>${escapeHTML(linkedWaPhone)}</b>`
                                : `&bull; <a href="javascript:void(0)" onclick="openWaLinkModal()" style="color:#f59e0b; font-weight:700; text-decoration:underline;">Connect WhatsApp Number &rarr;</a>`}</span>
                        </div>
                        <a href="javascript:void(0)" onclick="switchAdTab('integrations')" class="smart-action-link">Manage Page / WhatsApp &rarr;</a>
                    </div>
                `;
            } else {
                dashBanner.innerHTML = `
                    <div style="display:flex; align-items:center; justify-content:space-between; gap:0.75rem; flex-wrap:wrap; padding:0.8rem 1rem; border-radius:10px; background:rgba(245,158,11,0.1); border:1px solid rgba(245,158,11,0.3); font-size:0.82rem;">
                        <div>
                            <strong style="color:#f59e0b;">⚡ Connect Your Facebook Page:</strong>
                            <span>${assets.waba_active && suggestedWaPhone ? `Configured WABA <b>${escapeHTML(suggestedWaPhone)}</b> is ready — connect your Facebook Page first to run ads.` : 'Connect your Facebook Page to start running Smart Ads (you can link WhatsApp right away or later).'}</span>
                        </div>
                        <button type="button" class="smart-btn-primary-sm" onclick="switchAdTab('integrations'); startFacebookIntegrationFlow(false, this);">
                            Link Facebook Page
                        </button>
                    </div>
                `;
            }
        }

        // 3. Integrations tab — Configured WABA Switcher Banner (shown independently of FB Page!)
        const wabaBanner = document.getElementById('integrations-waba-banner');
        const connectCard = document.getElementById('integrations-connect-card');
        const connectedCard = document.getElementById('integrations-connected-card');

        if (wabaBanner) {
            if (assets.waba_active || wabaList.length > 0) {
                const selectedOrSuggested = linkedWaPhone || suggestedWaPhone;
                const optionsHtml = wabaList.map(w => `
                    <option value="${escapeHTML(w.display_phone_number)}" ${w.display_phone_number === selectedOrSuggested ? 'selected' : ''}>
                        ${escapeHTML(w.display_phone_number)} (${escapeHTML(w.verified_name || 'Configured WABA')})
                    </option>
                `).join('');
                wabaBanner.innerHTML = `
                    <div style="display:flex; align-items:center; justify-content:space-between; gap:0.75rem; flex-wrap:wrap; padding:0.85rem 1rem; border-radius:10px; background:rgba(16,185,129,0.1); border:1px solid rgba(16,185,129,0.3); font-size:0.84rem; color:var(--text-main);">
                        <div>
                            <strong style="color:#10b981;">✅ Configured WABA Ready:</strong>
                            <span>Available Business WhatsApp <b>${escapeHTML(selectedOrSuggested || 'Verified')}</b>${wabaList.length > 1 ? ' — switch numbers anytime:' : ''}</span>
                        </div>
                        ${wabaList.length > 1 ? `
                            <select onchange="switchActiveWabaNumber(this.value, this)" style="padding:0.4rem 0.7rem; border-radius:8px; background:var(--bg-card); border:1px solid var(--border); color:var(--text-main); font-size:0.8rem; font-weight:600;">
                                ${optionsHtml}
                            </select>
                        ` : `
                            <button type="button" class="btn secondary sm" onclick="openWaLinkModal()" style="font-size:0.76rem;">
                                ${isConnected ? (linkedWaPhone ? 'Switch / Custom Number' : 'Link to Page') : 'Configure WhatsApp'}
                            </button>
                        `}
                    </div>
                `;
            } else {
                wabaBanner.innerHTML = '';
            }
        }

        // Show Connected Page Card whenever a Facebook Page is saved — EVEN IF WhatsApp is not linked yet!
        if (connectCard && connectedCard) {
            if (isConnected) {
                connectCard.style.display = 'none';
                connectedCard.style.display = 'block';
                setText('int-fb-page-name', integ.page_name || 'Connected Facebook Page');
                setText('int-fb-source-badge', integ.fb_user_name ? `Successful • via ${integ.fb_user_name}` : 'Successful');
                const avatar = document.getElementById('int-fb-avatar');
                if (avatar && integ.page_name) avatar.textContent = integ.page_name.trim().charAt(0).toUpperCase();

                const waDisplayEl = document.getElementById('int-wa-phone-display');
                if (waDisplayEl) {
                    waDisplayEl.textContent = linkedWaPhone || 'Not linked yet (you can connect anytime)';
                    waDisplayEl.style.color = linkedWaPhone ? 'var(--text-main)' : '#f59e0b';
                }
                const waConnectBtn = document.getElementById('int-wa-connect-btn');
                if (waConnectBtn) {
                    waConnectBtn.textContent = linkedWaPhone ? 'Switch / Edit WhatsApp' : 'Connect WhatsApp';
                }
                const wabaPill = document.getElementById('int-wa-waba-pill');
                if (wabaPill) {
                    wabaPill.style.display = (linkedWaPhone && assets.waba_active) ? 'inline-block' : 'none';
                }

                const switcherWrap = document.getElementById('int-wa-switcher-wrap');
                const switcherSel = document.getElementById('int-wa-waba-select');
                if (switcherWrap && switcherSel) {
                    if (wabaList.length > 0) {
                        switcherWrap.style.display = 'block';
                        const placeholderOpt = !linkedWaPhone ? '<option value="">-- Quick-link a configured WABA number --</option>' : '';
                        switcherSel.innerHTML = placeholderOpt + wabaList.map(w => `
                            <option value="${escapeHTML(w.display_phone_number)}" ${w.display_phone_number === linkedWaPhone ? 'selected' : ''}>
                                ${escapeHTML(w.display_phone_number)} &bull; ${escapeHTML(w.verified_name || 'Configured WABA')}
                            </option>
                        `).join('') + (linkedWaPhone && !wabaList.some(w => w.display_phone_number === linkedWaPhone)
                            ? `<option value="${escapeHTML(linkedWaPhone)}" selected>${escapeHTML(linkedWaPhone)} (Custom)</option>`
                            : '');
                    } else {
                        switcherWrap.style.display = 'none';
                    }
                }

                // Direct Meta Ad Account & Budget Payment Status
                const adAccounts = (discoveredAdAccounts && discoveredAdAccounts.length > 0 ? discoveredAdAccounts : (assets.ad_accounts || []))
                    .filter(a => a && a.id && a.id !== 'act_default');
                const actId = integ.ad_account_id && integ.ad_account_id !== 'act_default' ? integ.ad_account_id : (adAccounts[0]?.id || '');
                const adAccDisp = document.getElementById('int-ad-account-display');
                const adPayBadge = document.getElementById('int-ad-payment-badge');
                const adPaySub = document.getElementById('int-ad-payment-sub');
                const adWrap = document.getElementById('int-ad-account-switcher-wrap');
                const adSel = document.getElementById('int-ad-account-select');
                const billingLink = document.getElementById('int-meta-billing-link');
                const hasPay = Boolean(integ.ad_account_has_payment || assets.has_payment_method);

                if (adAccDisp) {
                    adAccDisp.textContent = actId
                        ? `${integ.ad_account_name || 'Meta Ad Account'} (${actId})`
                        : 'Log in with Facebook to attach your Meta Ad Account';
                }
                if (adPayBadge) {
                    adPayBadge.style.display = 'inline-block';
                    adPayBadge.textContent = actId
                        ? (hasPay ? '✅ Payment Method Ready' : '⚠️ Add Payment in Meta')
                        : '0% Commission • Direct Meta Billing';
                    adPayBadge.style.color = hasPay ? '#10b981' : (actId ? '#f59e0b' : 'var(--text-muted)');
                }
                if (adPaySub) {
                    const fundTxt = integ.ad_account_funding_display ? `Funding: ${integ.ad_account_funding_display} • ` : '';
                    adPaySub.textContent = `${fundTxt}Currency: ${integ.ad_account_currency || 'INR'} — Ad budgets are billed directly by Meta with 0% Inspenox commission.`;
                }
                if (adWrap && adSel) {
                    if (adAccounts.length > 0) {
                        adWrap.style.display = 'block';
                        adSel.innerHTML = adAccounts.map(a => `
                            <option value="${escapeHTML(a.id)}" ${a.id === actId ? 'selected' : ''}>
                                ${escapeHTML(a.name)} (${escapeHTML(a.id)}) &bull; ${escapeHTML(a.currency || 'INR')}
                            </option>
                        `).join('');
                    } else {
                        adWrap.style.display = 'none';
                    }
                }
                if (billingLink) {
                    billingLink.href = getMetaBillingUrl();
                }

                const igBadge = document.getElementById('int-ig-connected-badge');
                if (igBadge) {
                    if (integ.instagram_username) {
                        igBadge.style.display = 'block';
                        igBadge.textContent = `✅ Connected Instagram: @${integ.instagram_username}`;
                    } else {
                        igBadge.style.display = 'none';
                    }
                }
            } else {
                connectCard.style.display = 'block';
                connectedCard.style.display = 'none';
            }
        }

        renderWizardLinkedStrip();
        renderWizardBillingSummary();
    }

    function renderWizardLinkedStrip() {
        const strip = document.getElementById('wizard-linked-strip');
        if (!strip) return;
        const integ = adsAssets?.integration || {};
        const wabaList = getAvailableWabaNumbers();
        const linkedWaPhone = currentAdForm.whatsapp_phone_number || integ.whatsapp_phone || '';
        const suggestedWaPhone = integ.suggested_waba_phone || wabaList[0]?.display_phone_number || '';
        const isPageConnected = Boolean(integ.is_connected && integ.page_id && !String(integ.page_id).startsWith('waba_auto_') && integ.page_id !== 'page_default');

        const wabaSelectorHtml = wabaList.length > 1
            ? `<select onchange="switchActiveWabaNumber(this.value, this)" style="padding:0.25rem 0.5rem; border-radius:6px; background:var(--bg-card); border:1px solid var(--border); color:var(--text-main); font-size:0.78rem; font-weight:700;">
                ${!linkedWaPhone ? '<option value="">-- Link WABA --</option>' : ''}
                ${wabaList.map(w => `<option value="${escapeHTML(w.display_phone_number)}" ${w.display_phone_number === linkedWaPhone ? 'selected' : ''}>${escapeHTML(w.display_phone_number)}</option>`).join('')}
               </select>`
            : (linkedWaPhone
                ? `<b>${escapeHTML(linkedWaPhone)}</b>`
                : `<span style="color:#f59e0b; font-weight:700;">Not linked yet</span>`);

        if (isPageConnected) {
            strip.innerHTML = `
                <div style="display:flex; align-items:center; gap:0.85rem; flex-wrap:wrap;">
                    <span>📘 Page: <b>${escapeHTML(integ.page_name)}</b> <a href="javascript:void(0)" onclick="startFacebookIntegrationFlow(true, this)" class="smart-action-link" style="font-size:0.74rem;">(Switch)</a></span>
                    <span>💬 WhatsApp: ${wabaSelectorHtml} <a href="javascript:void(0)" onclick="openWaLinkModal()" class="smart-action-link" style="font-size:0.74rem;">(${linkedWaPhone ? 'Edit' : 'Connect WhatsApp'})</a></span>
                </div>
                <a href="javascript:void(0)" onclick="switchAdTab('integrations')" class="smart-action-link">Manage Integrations</a>
            `;
        } else {
            strip.innerHTML = `
                <div style="display:flex; align-items:center; gap:0.75rem; flex-wrap:wrap;">
                    <span style="color:#f59e0b; font-weight:600;">⚠️ No Facebook Page linked yet.</span>
                    ${suggestedWaPhone ? `<span>💬 WABA Ready: <b>${escapeHTML(suggestedWaPhone)}</b></span>` : ''}
                </div>
                <button type="button" class="smart-btn-primary-sm" onclick="startFacebookIntegrationFlow(false, this)">
                    Link Facebook Page
                </button>
            `;
        }
    }

    // =========================================================================
    // 2. RECENT ADS CARDS / DEMO PREVIEW & FILTERING
    // =========================================================================
    function formatShortDate(dateInput) {
        if (!dateInput) return '';
        const d = new Date(dateInput);
        if (isNaN(d.getTime())) return '';
        return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    }

    function renderAdsCards(ads) {
        const grid = document.getElementById('ads-cards-grid');
        const titleEl = document.getElementById('ads-recent-title');
        const filterBar = document.getElementById('ads-filter-bar');
        const heroCta = document.getElementById('ads-hero-cta');
        if (!grid) return;

        if (heroCta) {
            heroCta.textContent = (!ads || ads.length === 0) ? 'Create My First Ad Now' : '+ Create New Ad';
        }

        if (!ads || ads.length === 0) {
            if (titleEl) titleEl.textContent = 'How ads report will look';
            if (filterBar) filterBar.style.display = 'none';
            grid.innerHTML = `
                <div class="smart-recent-card">
                    <div class="smart-recent-card-top">
                        <div>
                            <div style="font-weight:800; font-size:0.98rem; color:var(--text-main);">Whatsapp (Sample Campaign)</div>
                            <div style="font-size:0.78rem; color:#d97706; font-weight:600; margin-top:2px;">7-Day Starter Preview</div>
                        </div>
                        <span class="smart-stage-badge paused">Demo Ad</span>
                    </div>
                    <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem; padding-top:0.5rem; border-top:1px solid var(--border);">
                        <div>
                            <div style="font-size:1.3rem; font-weight:800; color:var(--text-main);">15,676</div>
                            <div style="font-size:0.72rem; color:var(--text-muted); font-weight:700;">AD VIEWS</div>
                        </div>
                        <div>
                            <div style="font-size:1.3rem; font-weight:800; color:var(--primary);">105</div>
                            <div style="font-size:0.72rem; color:var(--text-muted); font-weight:700;">CLICKS &amp; LEADS</div>
                        </div>
                    </div>
                </div>
            `;
            return;
        }

        if (titleEl) titleEl.textContent = 'Recent Ads';
        if (filterBar) filterBar.style.display = 'flex';

        grid.innerHTML = ads.map(ad => {
            const isPaused = ad.status === 'PAUSED';
            const stage = ad.review_stage || (ad.meta_ad_id && !String(ad.meta_ad_id).startsWith('meta_ad_') ? 'running' : 'ready_to_publish');
            let stageLabel = 'Ready to Publish';
            let badgeCls = 'ready';
            if (isPaused) { stageLabel = 'Paused'; badgeCls = 'paused'; }
            else if (stage === 'requirement_pending') { stageLabel = 'Requirement Pending'; badgeCls = 'pending'; }
            else if (stage === 'in_review') { stageLabel = 'In Review'; badgeCls = 'pending'; }
            else if (stage === 'running' || (ad.impressions || 0) > 0) { stageLabel = 'Running'; badgeCls = 'running'; }

            const startStr = formatShortDate(ad.created_at);
            const endStr = formatShortDate(ad.end_date);
            const durationText = ad.end_date ? `${startStr} to ${endStr}` : `Duration: ${ad.duration_days || 17} days`;
            const remaining = parseFloat(ad.remaining_budget ?? ad.total_budget ?? 0);

            const isLiveMetrics = stageLabel === 'Running';
            const bodyHtml = isLiveMetrics ? `
                <div style="display:flex; gap:1rem; align-items:center;">
                    <div style="width:68px; height:68px; border-radius:12px; background:var(--bg-surface); border:1px solid var(--border); overflow:hidden; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
                        ${ad.media_url ? `<img src="${escapeHTML(ad.media_url)}" style="width:100%; height:100%; object-fit:cover;" alt="Ad"/>` : '<span style="font-size:1.8rem;">📢</span>'}
                    </div>
                    <div style="flex:1; display:grid; grid-template-columns:1fr 1fr; gap:0.55rem 1rem;">
                        <div>
                            <div style="font-weight:800; font-size:0.95rem;">${Number(ad.impressions || 0).toLocaleString('en-IN')}</div>
                            <div style="font-size:0.68rem; color:var(--text-muted); font-weight:700;">AD VIEWS</div>
                        </div>
                        <div>
                            <div style="font-weight:800; font-size:0.95rem;">${Number(ad.clicks || 0).toLocaleString('en-IN')}</div>
                            <div style="font-size:0.68rem; color:var(--text-muted); font-weight:700;">CLICKS</div>
                        </div>
                        <div>
                            <div style="font-weight:800; font-size:0.95rem;">₹${remaining.toLocaleString('en-IN')}</div>
                            <div style="font-size:0.68rem; color:var(--text-muted); font-weight:700;">BUDGET</div>
                        </div>
                        <div>
                            <div style="font-weight:800; font-size:0.9rem;">📘 📸</div>
                            <div style="font-size:0.68rem; color:var(--text-muted); font-weight:700;">PLATFORM</div>
                        </div>
                    </div>
                </div>
            ` : `
                <div class="smart-progress-track">
                    <div class="smart-progress-line"></div>
                    <div class="smart-progress-node ${stage === 'requirement_pending' ? 'current' : 'done'}">
                        <span class="smart-progress-dot"></span>
                        <span>Requirement<br>Pending</span>
                    </div>
                    <div class="smart-progress-node ${stage === 'ready_to_publish' ? 'current' : (stage === 'in_review' ? 'done' : '')}">
                        <span class="smart-progress-dot"></span>
                        <span>Ready to<br>Publish</span>
                    </div>
                    <div class="smart-progress-node ${stage === 'in_review' ? 'current' : ''}">
                        <span class="smart-progress-dot"></span>
                        <span>In<br>Review</span>
                    </div>
                </div>
                <div style="font-size:0.78rem; color:var(--text-muted);">
                    ${stage === 'requirement_pending' ? 'Custom creative design requested — upload media or await designer output.' : 'Your ad is ready &amp; linked with WhatsApp Click-to-Chat.'}
                </div>
            `;

            return `
                <div class="smart-recent-card">
                    <div class="smart-recent-card-top">
                        <div style="min-width:0;">
                            <div style="font-weight:800; font-size:0.96rem; color:var(--text-main); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                                ${escapeHTML(ad.name)}
                            </div>
                            <div style="font-size:0.76rem; color:#d97706; font-weight:600; margin-top:2px;">
                                ${escapeHTML(durationText)} &bull; ${ad.duration_days || 17} days
                            </div>
                        </div>
                        <span class="smart-stage-badge ${badgeCls}">${stageLabel}</span>
                    </div>
                    ${bodyHtml}
                    <div style="display:flex; align-items:center; justify-content:space-between; gap:0.6rem; padding-top:0.55rem; border-top:1px solid var(--border);">
                        <button type="button" class="btn secondary sm" onclick="openExtendAdModal(${ad.id})" style="font-size:0.76rem;">
                            Extend Ad
                        </button>
                        <button type="button" class="smart-btn-primary-sm" onclick="openAdDetail(${ad.id}, this)">
                            See Details &rsaquo;
                        </button>
                    </div>
                </div>
            `;
        }).join('');
    }

    function filterAdsTable() {
        const q = (document.getElementById('ads-search-input')?.value || '').toLowerCase().trim();
        const st = document.getElementById('ads-status-filter')?.value || 'ALL';
        const filtered = (adsList || []).filter(ad => {
            const matchQ = !q || (ad.name || '').toLowerCase().includes(q) || String(ad.meta_ad_id || '').includes(q);
            const matchS = st === 'ALL' || ad.status === st;
            return matchQ && matchS;
        });
        renderAdsCards(filtered);
    }
    window.filterAdsTable = filterAdsTable;

    // =========================================================================
    // 3. 3-STEP WIZARD FLOW (01 PACKAGE -> 02 MEDIA -> 03 AUDIENCE)
    // =========================================================================
    function openCreateAdModal() {
        currentAdForm = createDefaultForm();
        if (adsAssets) applyAutoIntegrationDefaults(adsAssets);

        // Reset DOM inputs
        const nameIn = document.getElementById('ad-form-name');
        if (nameIn) nameIn.value = '';
        const budgetIn = document.getElementById('ad-form-budget');
        if (budgetIn) budgetIn.value = String(PACKAGES.growth.daily);
        const capIn = document.getElementById('ad-form-primary-text');
        if (capIn) capIn.value = currentAdForm.primary_text;
        const iceIn = document.getElementById('ad-form-icebreaker');
        if (iceIn) iceIn.value = currentAdForm.icebreaker_message;
        const panCheck = document.getElementById('ad-pan-india-check');
        if (panCheck) panCheck.checked = true;

        clearSelectedAdMedia();
        selectAdPackage('growth');
        selectAdGender('ALL');
        renderTargetAreasChips();
        updateEstimatedAudience();

        // Ensure #view-ads is active if called from another view
        const adsView = document.getElementById('view-ads');
        if (adsView && !adsView.classList.contains('active') && typeof window.switchView === 'function') {
            window.switchView('ads');
        }

        switchAdTab('create');
        setAdStep(1);
    }
    window.openCreateAdModal = openCreateAdModal;

    function closeCreateAdModal() {
        switchAdTab('dashboard');
    }
    window.closeCreateAdModal = closeCreateAdModal;

    function setAdStep(step) {
        currentAdStep = Math.max(1, Math.min(3, step));
        setText('wizard-step-title', STEP_TITLES[currentAdStep]);

        for (let i = 1; i <= 3; i++) {
            const bodyEl = document.getElementById(`wizard-step-${i}`);
            if (bodyEl) bodyEl.style.display = (i === currentAdStep) ? 'block' : 'none';

            const circleEl = document.getElementById(`wizard-step-num-${i}`);
            if (circleEl) {
                circleEl.classList.toggle('active', i === currentAdStep);
                circleEl.classList.toggle('completed', i < currentAdStep);
            }
            if (i < 3) {
                const lineEl = document.getElementById(`wizard-step-line-${i}`);
                if (lineEl) lineEl.classList.toggle('completed', i < currentAdStep);
            }
        }

        const btnPrev = document.getElementById('wizard-btn-prev');
        const btnNext = document.getElementById('wizard-btn-next');
        const btnLaunch = document.getElementById('wizard-btn-launch');
        if (btnPrev) btnPrev.style.display = currentAdStep > 1 ? 'inline-flex' : 'none';
        if (btnNext) btnNext.style.display = currentAdStep < 3 ? 'inline-flex' : 'none';
        if (btnLaunch) btnLaunch.style.display = currentAdStep === 3 ? 'inline-flex' : 'none';
    }
    window.setAdStep = setAdStep;

    function nextAdStep() {
        if (currentAdStep === 1) {
            const nameVal = (document.getElementById('ad-form-name')?.value || '').trim();
            if (nameVal) currentAdForm.name = nameVal;
            const bVal = parseFloat(document.getElementById('ad-form-budget')?.value || currentAdForm.daily_budget);
            if (!isNaN(bVal) && bVal >= 100) {
                currentAdForm.daily_budget = bVal;
            }
        } else if (currentAdStep === 2) {
            if (!currentAdForm.media_url && !currentAdForm.custom_design_requested) {
                toast('Please upload an image/video, pick from Media Library, or select Request Custom Design.', 'warning');
                return;
            }
            currentAdForm.primary_text = (document.getElementById('ad-form-primary-text')?.value || '').trim() || currentAdForm.primary_text;
            currentAdForm.icebreaker_message = (document.getElementById('ad-form-icebreaker')?.value || '').trim() || currentAdForm.icebreaker_message;
            currentAdForm.custom_design_notes = (document.getElementById('ad-custom-design-notes')?.value || '').trim();
        }
        if (currentAdStep < 3) setAdStep(currentAdStep + 1);
    }
    window.nextAdStep = nextAdStep;

    function prevAdStep() {
        if (currentAdStep > 1) setAdStep(currentAdStep - 1);
    }
    window.prevAdStep = prevAdStep;

    // Step 1 helpers
    function selectAdPackage(pkgId) {
        const pkg = PACKAGES[pkgId] || PACKAGES.growth;
        currentAdForm.package_id = pkg.id;
        currentAdForm.package_name = pkg.name;
        currentAdForm.duration_days = pkg.days;
        currentAdForm.total_budget = pkg.total;
        currentAdForm.daily_budget = pkg.daily;

        Object.keys(PACKAGES).forEach(k => {
            const card = document.getElementById(`pkg-card-${k}`);
            if (!card) return;
            const isSel = k === pkg.id;
            card.classList.toggle('selected', isSel);
            const btn = card.querySelector('.pkg-choose-btn');
            if (btn) btn.textContent = isSel ? 'Selected' : 'Choose Plan';
        });

        const budgetIn = document.getElementById('ad-form-budget');
        if (budgetIn) budgetIn.value = String(pkg.daily);
        renderWizardBillingSummary();
    }
    window.selectAdPackage = selectAdPackage;

    function onCustomDailyBudgetInput(val) {
        const num = parseFloat(val);
        if (!isNaN(num) && num >= 100) {
            currentAdForm.daily_budget = num;
            currentAdForm.total_budget = Math.round(num * (currentAdForm.duration_days || 17));
            renderWizardBillingSummary();
        }
    }
    window.onCustomDailyBudgetInput = onCustomDailyBudgetInput;

    // Step 2 helpers
    function toggleCustomDesign() {
        currentAdForm.custom_design_requested = !currentAdForm.custom_design_requested;
        const card = document.getElementById('ad-custom-design-card');
        const noteBox = document.getElementById('ad-custom-design-note-box');
        const btn = document.getElementById('btn-request-custom-design');
        if (card) card.classList.toggle('active', currentAdForm.custom_design_requested);
        if (noteBox) noteBox.style.display = currentAdForm.custom_design_requested ? 'block' : 'none';
        if (btn) btn.textContent = currentAdForm.custom_design_requested ? '✓ Custom Design Selected' : 'Request Custom Design';
    }
    window.toggleCustomDesign = toggleCustomDesign;

    async function handleAdMediaUpload(event) {
        const file = event?.target?.files?.[0];
        if (!file) return;

        if (file.size > 20 * 1024 * 1024) {
            toast('File exceeds 20 MB maximum size. Please pick a smaller image or video.', 'error');
            event.target.value = '';
            return;
        }

        const isVideo = file.type.startsWith('video') || file.name.toLowerCase().endsWith('.mp4');
        currentAdForm.media_type = isVideo ? 'video' : 'image';
        setText('ad-upload-status-text', `Loading ${file.name}...`);

        const reader = new FileReader();
        reader.onload = async (e) => {
            const dataUrl = e.target.result;
            currentAdForm.media_url = dataUrl;
            renderAdMediaPreview(dataUrl, isVideo, file.name);
            setText('ad-upload-status-text', `✅ Ready: ${file.name}`);

            // Best-effort sync to Workspace Media Library if file <= 16 MB
            if (file.size <= 16 * 1024 * 1024) {
                try {
                    await apiFetch('/api/media', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            name: file.name,
                            type: isVideo ? 'video' : 'image',
                            file_url: isVideo ? null : dataUrl,
                            company_id: getActiveCompanyId()
                        })
                    });
                } catch (err) {}
            }
        };
        reader.readAsDataURL(file);
    }
    window.handleAdMediaUpload = handleAdMediaUpload;

    function renderAdMediaPreview(url, isVideo, label = '') {
        const box = document.getElementById('ad-uploaded-preview-box');
        const inner = document.getElementById('ad-uploaded-preview-inner');
        if (!box || !inner) return;
        box.style.display = 'block';
        inner.innerHTML = isVideo
            ? `<video src="${escapeHTML(url)}" controls></video><div style="text-align:center; font-size:0.75rem; color:var(--text-muted); margin-top:4px;">${escapeHTML(label)}</div>`
            : `<img src="${escapeHTML(url)}" alt="${escapeHTML(label || 'Ad creative')}" />`;
    }

    function clearSelectedAdMedia() {
        currentAdForm.media_url = '';
        currentAdForm.media_type = 'image';
        const box = document.getElementById('ad-uploaded-preview-box');
        if (box) box.style.display = 'none';
        const input = document.getElementById('ad-media-file-input');
        if (input) input.value = '';
        setText('ad-upload-status-text', '');
    }
    window.clearSelectedAdMedia = clearSelectedAdMedia;

    async function openAdMediaPickerModal() {
        openSmartModal('ad-media-picker-modal');
        const grid = document.getElementById('ad-media-picker-grid');
        if (!grid) return;
        grid.innerHTML = `<div style="grid-column:1/-1; text-align:center; padding:1.5rem; color:var(--text-muted);">Loading Media Library...</div>`;
        try {
            const res = await apiFetch('/api/media');
            const list = await res.json();
            const items = Array.isArray(list) ? list.filter(m => m.file_url) : [];
            pickerMediaItems = items;
            if (items.length === 0) {
                grid.innerHTML = `<div style="grid-column:1/-1; text-align:center; padding:1.5rem; color:var(--text-muted);">No image/video thumbnails in Media Library yet. Upload a file directly!</div>`;
                return;
            }
            grid.innerHTML = items.map((m, idx) => `
                <div style="border:1px solid var(--border); border-radius:10px; overflow:hidden; cursor:pointer; background:var(--bg-surface);"
                    onclick="pickLibraryMediaByIndex(${idx})">
                    <img src="${escapeHTML(m.file_url)}" style="width:100%; height:105px; object-fit:cover; display:block;" alt="${escapeHTML(m.name)}" />
                    <div style="padding:0.4rem 0.5rem; font-size:0.72rem; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHTML(m.name)}</div>
                </div>
            `).join('');
        } catch (e) {
            grid.innerHTML = `<div style="grid-column:1/-1; color:var(--error);">Failed to load media: ${escapeHTML(e.message)}</div>`;
        }
    }
    window.openAdMediaPickerModal = openAdMediaPickerModal;

    function pickLibraryMediaByIndex(idx) {
        const m = pickerMediaItems[idx];
        if (!m || !m.file_url) return;
        currentAdForm.media_url = m.file_url;
        currentAdForm.media_type = (m.type === 'video') ? 'video' : 'image';
        renderAdMediaPreview(m.file_url, currentAdForm.media_type === 'video', m.name || 'Media');
        setText('ad-upload-status-text', `✅ Selected from Library: ${m.name || 'Media'}`);
        closeSmartModal('ad-media-picker-modal');
    }
    window.pickLibraryMediaByIndex = pickLibraryMediaByIndex;

    // Step 3 helpers
    function selectAdGender(gender) {
        currentAdForm.targeting.gender = gender;
        document.querySelectorAll('.smart-gender-pill').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-gender') === gender);
        });
        updateEstimatedAudience();
    }
    window.selectAdGender = selectAdGender;

    function togglePanIndia(checked) {
        currentAdForm.targeting.pan_india = Boolean(checked);
        if (checked) {
            currentAdForm.targeting.target_areas = [];
            renderTargetAreasChips();
        }
        updateEstimatedAudience();
    }
    window.togglePanIndia = togglePanIndia;

    function addTargetArea() {
        const input = document.getElementById('ad-target-area-input');
        const val = (input?.value || '').trim();
        if (!val) return;
        if (!currentAdForm.targeting.target_areas.includes(val)) {
            currentAdForm.targeting.target_areas.push(val);
        }
        currentAdForm.targeting.pan_india = false;
        const panCheck = document.getElementById('ad-pan-india-check');
        if (panCheck) panCheck.checked = false;
        if (input) input.value = '';
        renderTargetAreasChips();
        updateEstimatedAudience();
    }
    window.addTargetArea = addTargetArea;

    function removeTargetArea(idx) {
        currentAdForm.targeting.target_areas.splice(idx, 1);
        if (currentAdForm.targeting.target_areas.length === 0) {
            currentAdForm.targeting.pan_india = true;
            const panCheck = document.getElementById('ad-pan-india-check');
            if (panCheck) panCheck.checked = true;
        }
        renderTargetAreasChips();
        updateEstimatedAudience();
    }
    window.removeTargetArea = removeTargetArea;

    function renderTargetAreasChips() {
        const container = document.getElementById('ad-target-areas-chips');
        if (!container) return;
        const areas = currentAdForm.targeting.target_areas || [];
        container.innerHTML = areas.map((a, idx) => `
            <span class="smart-area-chip">
                <span>📍 ${escapeHTML(a)}</span>
                <button type="button" onclick="removeTargetArea(${idx})" aria-label="Remove">×</button>
            </span>
        `).join('');
    }

    function toggleTargetingSuggestion(btn, label) {
        btn.classList.toggle('active');
        const input = document.getElementById('ad-targeting-suggestions-input');
        const activeLabels = Array.from(document.querySelectorAll('.smart-suggestion-chip.active')).map(el => el.textContent.trim());
        currentAdForm.targeting.interests = activeLabels.join(', ');
        if (input) input.value = currentAdForm.targeting.interests;
    }
    window.toggleTargetingSuggestion = toggleTargetingSuggestion;

    function updateEstimatedAudience() {
        const gender = currentAdForm.targeting.gender || 'ALL';
        const isPanIndia = currentAdForm.targeting.pan_india || (currentAdForm.targeting.target_areas || []).length === 0;
        let minCr = 60.6;
        let maxCr = 71.3;
        if (gender !== 'ALL') {
            minCr = 29.4;
            maxCr = 35.8;
        }
        if (isPanIndia) {
            setText('ad-estimated-audience-size', `${minCr} Cr – ${maxCr} Cr`);
        } else {
            const count = currentAdForm.targeting.target_areas.length;
            const minLakh = (count * (gender === 'ALL' ? 14.5 : 7.2)).toFixed(1);
            const maxLakh = (count * (gender === 'ALL' ? 24.0 : 12.1)).toFixed(1);
            setText('ad-estimated-audience-size', `${minLakh} Lakh – ${maxLakh} Lakh`);
        }
    }

    // Launch Ad (Step 3 submit)
    async function publishAd() {
        if (!currentAdForm.targeting.pan_india && (!currentAdForm.targeting.target_areas || currentAdForm.targeting.target_areas.length === 0)) {
            toast('Please select Pan India or add at least one Target Area.', 'warning');
            return;
        }

        const sugIn = document.getElementById('ad-targeting-suggestions-input');
        if (sugIn && sugIn.value.trim()) {
            currentAdForm.targeting.interests = sugIn.value.trim();
        }
        const nameIn = document.getElementById('ad-form-name');
        if (nameIn && nameIn.value.trim()) {
            currentAdForm.name = nameIn.value.trim();
        }

        await withButtonLoading('wizard-btn-launch', 'Launching Ad...', async () => {
            try {
                const payload = {
                    ...currentAdForm,
                    company_id: getActiveCompanyId()
                };
                const res = await apiFetch('/api/ads?action=create', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });
                const data = await res.json();
                if (data && data.success) {
                    const billingWrap = document.getElementById('ad-thankyou-billing-wrap');
                    const billingLink = document.getElementById('btn-thankyou-billing-link');
                    const billingNote = document.getElementById('ad-thankyou-billing-note');
                    if (billingLink) billingLink.href = data.meta_billing_url || getMetaBillingUrl();
                    if (billingWrap) {
                        const needsBillingCta = Boolean(data.meta_payment_required || !data.meta_live_published || !adsAssets?.integration?.ad_account_has_payment);
                        billingWrap.style.display = needsBillingCta ? 'block' : 'none';
                        if (billingNote) {
                            billingNote.textContent = data.meta_payment_required
                                ? `Meta requires a payment method on your Ad Account (${data.meta_error || 'Add Card / UPI / Funds'}) before ad delivery starts.`
                                : 'Ensure your Meta Ad Account has funds or card attached — Meta bills your ad budget directly at 0% commission.';
                        }
                    }
                    setText(
                        'ad-thankyou-message',
                        data.meta_live_published
                            ? 'Congratulations! Your campaign is published live to Meta Ads Manager.'
                            : 'Your Smart Ad has been submitted! Complete your Meta Ad Account payment (if needed) to start live delivery.'
                    );
                    openSmartModal('ad-thankyou-modal');
                    await loadAds();
                } else {
                    toast(data?.error || 'Failed to launch Smart Ad', 'error');
                    if (data?.needs_whatsapp_link) {
                        openWaLinkModal();
                    }
                }
            } catch (err) {
                toast('Error launching ad: ' + err.message, 'error');
            }
        });
    }
    window.publishAd = publishAd;

    function goToDashboardFromThankYou() {
        closeSmartModal('ad-thankyou-modal');
        switchAdTab('dashboard');
    }
    window.goToDashboardFromThankYou = goToDashboardFromThankYou;

    // =========================================================================
    // 4. FACEBOOK PAGE CONNECT + WABA SWITCHER FLOW
    // =========================================================================
    async function startFacebookIntegrationFlow(skipStepsGuide = false, triggerBtn = null) {
        if (!adsAssets) {
            await withButtonLoading(triggerBtn, 'Loading...', async () => {
                await loadAds();
            });
        }
        if (skipStepsGuide) {
            continueFromFbSteps();
        } else {
            openSmartModal('fb-steps-modal');
        }
    }
    window.startFacebookIntegrationFlow = startFacebookIntegrationFlow;

    function continueFromFbSteps() {
        closeSmartModal('fb-steps-modal');
        const redirectInput = document.getElementById('fb-oauth-redirect-url-display');
        if (redirectInput) redirectInput.value = `${window.location.origin}/fb-callback.html`;
        const setupBox = document.getElementById('fb-app-setup-box');
        if (setupBox) setupBox.style.display = 'none';
        const errBox = document.getElementById('fb-oauth-error-box');
        if (errBox) errBox.style.display = 'none';
        const closedHelp = document.getElementById('fb-oauth-closed-help');
        if (closedHelp) closedHelp.style.display = 'none';
        const rereqBtn = document.getElementById('btn-fb-rerequest');
        if (rereqBtn) rereqBtn.style.display = adsAssets?.meta_app_id ? 'block' : 'none';
        const noPagesHint = document.getElementById('fb-no-pages-hint');
        if (noPagesHint) {
            noPagesHint.textContent = adsAssets?.meta_app_id
                ? 'Grant Pages permission or enter your Facebook Page details below:'
                : 'Enter your Facebook Page Name & URL below to connect your Page for ads:';
        }
        const noPagesHelper = document.getElementById('fb-no-pages-helper');
        if (noPagesHelper) {
            const pagesList = (discoveredPages && discoveredPages.length > 0 ? discoveredPages : (adsAssets?.pages || []))
                .filter(p => p && p.id && p.id !== 'page_default' && !String(p.id).startsWith('waba_auto_'));
            noPagesHelper.style.display = (selectedFbUser && pagesList.length === 0) ? 'block' : 'none';
        }
        const manualDetails = document.getElementById('fb-manual-token-details');
        if (manualDetails) {
            const isSuper = typeof window.isSuperAdmin === 'function' && window.isSuperAdmin();
            manualDetails.style.display = isSuper ? 'block' : 'none';
        }
        if (adsAssets?.meta_app_id) {
            const appIdInput = document.getElementById('fb-setup-app-id');
            if (appIdInput) appIdInput.value = adsAssets.meta_app_id;
        }
        const cfgIdInput = document.getElementById('fb-setup-config-id');
        if (cfgIdInput) cfgIdInput.value = adsAssets?.meta_login_config_id || '';
        renderFbLoggedInBanner();
        renderFbPagesRadioList();
        renderModalAdAccounts();
        openSmartModal('fb-connect-modal');
    }
    window.continueFromFbSteps = continueFromFbSteps;

    function toggleFbAppSetupBox(forceShow = null) {
        const box = document.getElementById('fb-app-setup-box');
        if (!box) return;
        const redirectInput = document.getElementById('fb-oauth-redirect-url-display');
        if (redirectInput) redirectInput.value = `${window.location.origin}/fb-callback.html`;
        const domEl = document.getElementById('fb-oauth-domain-display');
        if (domEl) domEl.textContent = window.location.hostname || 'marketing.inspenox.in';
        const show = forceShow !== null ? forceShow : (box.style.display === 'none');
        box.style.display = show ? 'block' : 'none';
    }
    window.toggleFbAppSetupBox = toggleFbAppSetupBox;

    function copyInputWithFeedback(inputId, triggerBtn, fallbackBtnId, toastMsg) {
        const input = document.getElementById(inputId);
        if (!input) return;
        const btn = resolveButtonEl(triggerBtn || fallbackBtnId);
        const markCopied = () => {
            if (btn) {
                const orig = btn.textContent;
                btn.textContent = '✓ Copied!';
                setTimeout(() => { btn.textContent = orig; }, 1600);
            }
            toast(toastMsg, 'success');
        };
        navigator.clipboard?.writeText(input.value).then(markCopied).catch(() => {
            input.select();
            document.execCommand('copy');
            markCopied();
        });
    }

    function copyFbRedirectUri(triggerBtn = null) {
        copyInputWithFeedback('fb-oauth-redirect-url-display', triggerBtn, 'btn-copy-fb-redirect', 'Redirect URI copied!');
    }
    window.copyFbRedirectUri = copyFbRedirectUri;

    async function saveMetaAppConfigAndLogin(triggerBtn = null) {
        const appId = (document.getElementById('fb-setup-app-id')?.value || '').trim();
        const appSecret = (document.getElementById('fb-setup-app-secret')?.value || '').trim();
        const configId = (document.getElementById('fb-setup-config-id')?.value || '').trim();
        if (!/^\d{6,30}$/.test(appId)) {
            toast('Please enter a valid numeric Facebook App ID.', 'warning');
            return;
        }
        const btnEl = triggerBtn || document.getElementById('btn-fb-save-app');
        setButtonLoading(btnEl, true, 'Saving Platform App...');
        // Open popup synchronously on click to avoid browser popup-blocker after await fetch
        const preopenedPopup = window.open('about:blank', 'inspenox_fb_oauth', 'width=620,height=720,scrollbars=yes');
        try {
            const res = await apiFetch('/api/ads?action=save-app-config', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    company_id: getActiveCompanyId(),
                    meta_app_id: appId,
                    meta_app_secret: appSecret || undefined,
                    meta_login_config_id: configId || undefined
                })
            });
            const data = await res.json();
            if (!data.success) {
                if (preopenedPopup && !preopenedPopup.closed) preopenedPopup.close();
                toast(data.error || 'Failed to save Facebook App ID', 'error');
                return;
            }
            if (!adsAssets) adsAssets = {};
            adsAssets.meta_app_id = data.meta_app_id;
            adsAssets.meta_login_config_id = data.meta_login_config_id || configId || null;
            adsAssets.has_meta_oauth = true;
            adsAssets.has_app_secret = Boolean(data.has_app_secret);
            adsAssets.fb_oauth_mode = data.fb_oauth_mode || 'token';
            toggleFbAppSetupBox(false);
            toast('Platform Facebook App saved for all companies! Opening Facebook Login...', 'success');
            triggerFacebookOAuth({ preopenedPopup });
        } catch (err) {
            if (preopenedPopup && !preopenedPopup.closed) preopenedPopup.close();
            toast('Error saving Meta App ID: ' + err.message, 'error');
        } finally {
            setButtonLoading(btnEl, false);
        }
    }
    window.saveMetaAppConfigAndLogin = saveMetaAppConfigAndLogin;

    function triggerFacebookOAuth(opts = {}, triggerBtn = null) {
        const oauthBtn = triggerBtn || (
            opts.reauth ? document.getElementById('btn-fb-switch-account')
            : (opts.ignoreConfigId ? document.getElementById('btn-fb-try-minimal')
            : (opts.rerequest ? document.getElementById('btn-fb-rerequest')
            : (opts.basicScopesOnly ? document.getElementById('btn-fb-retry-basic') : document.getElementById('btn-fb-oauth-login'))))
        );
        const appId = adsAssets?.meta_app_id;
        if (!appId) {
            if (opts.preopenedPopup && !opts.preopenedPopup.closed) opts.preopenedPopup.close();
            const isSuper = typeof window.isSuperAdmin === 'function' && window.isSuperAdmin();
            if (isSuper) {
                toggleFbAppSetupBox(true);
                toast('Save your platform Facebook App ID once below to enable direct Facebook Login for all companies.', 'info');
            } else {
                toggleFbNoPagesHelper(true);
                toast('Platform Facebook Login popup is pending Admin setup. Enter your Page details below.', 'info');
            }
            return;
        }

        const errBox = document.getElementById('fb-oauth-error-box');
        if (errBox) errBox.style.display = 'none';
        const closedHelp = document.getElementById('fb-oauth-closed-help');
        if (closedHelp) closedHelp.style.display = 'none';

        setButtonLoading(oauthBtn, true, 'Connecting to Facebook...');

        const redirectUri = `${window.location.origin}/fb-callback.html`;
        const useConfigId = Boolean(adsAssets?.meta_login_config_id && !opts.basicScopesOnly && !opts.ignoreConfigId);
        const responseType = (useConfigId || (adsAssets?.fb_oauth_mode === 'code' && adsAssets?.has_app_secret)) ? 'code' : 'token';

        let oauthUrl = `https://www.facebook.com/v20.0/dialog/oauth?client_id=${encodeURIComponent(appId)}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=${responseType}`;
        if (useConfigId) {
            // Facebook Login for Business uses config_id permissions instead of raw scopes
            oauthUrl += `&config_id=${encodeURIComponent(adsAssets.meta_login_config_id)}&override_default_response_type=true`;
        } else {
            const scopes = opts.basicScopesOnly
                ? 'public_profile,pages_show_list'
                : 'public_profile,pages_show_list,pages_read_engagement,pages_manage_ads,ads_management,ads_read,business_management,whatsapp_business_management';
            oauthUrl += `&scope=${encodeURIComponent(scopes)}`;
        }
        oauthUrl += opts.reauth ? '&auth_type=reauthenticate' : '&auth_type=rerequest';

        let popup = opts.preopenedPopup;
        if (popup && !popup.closed) {
            popup.location.href = oauthUrl;
        } else {
            popup = window.open(oauthUrl, 'inspenox_fb_oauth', 'width=620,height=720,scrollbars=yes');
        }
        if (!popup) {
            setButtonLoading(oauthBtn, false);
            toast('Popup blocked by browser. Redirecting to Facebook Login in this tab...', 'info');
            window.location.href = oauthUrl;
            return;
        }

        let handled = false;
        const cleanup = () => {
            clearInterval(timer);
            window.removeEventListener('message', onMsg);
        };

        const processPayload = async (payload) => {
            if (handled || !payload) return;
            handled = true;
            cleanup();
            try {
                if (payload.error) {
                    showFbOAuthError(payload.error_description || payload.error);
                    return;
                }
                if (closedHelp) closedHelp.style.display = 'none';
                if (payload.code) {
                    await exchangeFbOAuthCode(payload.code, payload.redirect_uri || redirectUri);
                } else if (payload.access_token) {
                    await handleVerifiedFbToken(payload.access_token);
                }
            } finally {
                setButtonLoading(oauthBtn, false);
            }
        };

        const onMsg = async (event) => {
            if (event.origin !== window.location.origin) return;
            if (event.data && event.data.type === 'INSPENOX_FB_OAUTH') {
                await processPayload(event.data);
            }
        };
        window.addEventListener('message', onMsg);

        const timer = setInterval(async () => {
            try {
                if (popup.closed) {
                    cleanup();
                    const raw = sessionStorage.getItem('inspenox_fb_oauth_payload');
                    if (raw) {
                        sessionStorage.removeItem('inspenox_fb_oauth_payload');
                        await processPayload(JSON.parse(raw));
                    } else {
                        setButtonLoading(oauthBtn, false);
                        if (closedHelp) closedHelp.style.display = 'block';
                        toggleFbNoPagesHelper(true);
                    }
                    return;
                }
                if (popup.location.origin === window.location.origin && popup.location.pathname.includes('fb-callback')) {
                    const hash = new URLSearchParams((popup.location.hash || '').replace(/^#/, ''));
                    const query = new URLSearchParams(popup.location.search || '');
                    const tok = hash.get('access_token') || query.get('access_token');
                    const code = query.get('code');
                    const err = query.get('error') || hash.get('error');
                    const errDesc = query.get('error_description') || hash.get('error_description');
                    if (tok || code || err) {
                        popup.close();
                        await processPayload({ access_token: tok, code, error: err, error_description: errDesc, redirect_uri: redirectUri });
                    }
                }
            } catch (e) {
                // Cross-origin until redirect returns to same origin
            }
        }, 450);
    }
    window.triggerFacebookOAuth = triggerFacebookOAuth;

    function showFbOAuthError(message) {
        const errBox = document.getElementById('fb-oauth-error-box');
        const errText = document.getElementById('fb-oauth-error-text');
        if (errBox && errText) {
            errText.innerHTML = `<b>Facebook Login Error:</b> ${escapeHTML(message)}<br><small style="color:var(--text-muted);">Ensure <code>${escapeHTML(window.location.origin)}/fb-callback.html</code> is allowed in your Meta App OAuth Redirect URIs.</small>`;
            errBox.style.display = 'block';
        }
        toast(message, 'error');
    }

    async function exchangeFbOAuthCode(code, redirectUri) {
        try {
            const res = await apiFetch('/api/ads?action=fb-oauth-exchange', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ code, redirect_uri: redirectUri, company_id: getActiveCompanyId() })
            });
            const data = await res.json();
            if (!data.success) {
                showFbOAuthError(data.error || 'Facebook code exchange failed');
                return;
            }
            applyDiscoveredFacebookAccount(data);
        } catch (err) {
            showFbOAuthError(err.message);
        }
    }

    async function connectViaManualFbToken(triggerBtn = null) {
        const token = (document.getElementById('fb-manual-token-input')?.value || '').trim();
        if (!token) {
            toast('Please paste a valid Facebook / Meta access token.', 'warning');
            return;
        }
        await withButtonLoading(triggerBtn || 'btn-fb-manual-token', 'Verifying...', async () => {
            await handleVerifiedFbToken(token);
        });
    }
    window.connectViaManualFbToken = connectViaManualFbToken;

    async function handleVerifiedFbToken(token) {
        try {
            const res = await apiFetch('/api/ads?action=verify-fb-token', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ access_token: token, company_id: getActiveCompanyId() })
            });
            const data = await res.json();
            if (!data.success) {
                toast(data.error || 'Could not verify Facebook token', 'error');
                return;
            }
            applyDiscoveredFacebookAccount(data);
        } catch (err) {
            toast('Token verification error: ' + err.message, 'error');
        }
    }

    function toggleFbNoPagesHelper(forceShow = null) {
        const helper = document.getElementById('fb-no-pages-helper');
        if (!helper) return;
        const show = forceShow !== null ? Boolean(forceShow) : (helper.style.display === 'none');
        helper.style.display = show ? 'block' : 'none';
    }
    window.toggleFbNoPagesHelper = toggleFbNoPagesHelper;

    function connectManualPageAfterLogin() {
        const nameInput = document.getElementById('fb-manual-page-name');
        const urlInput = document.getElementById('fb-manual-page-url');
        const adAccInput = document.getElementById('fb-manual-ad-account');
        const pageName = (nameInput?.value || '').trim();
        const rawUrl = (urlInput?.value || '').trim();
        const rawAdAcc = (adAccInput?.value || '').trim();

        if (!pageName || pageName.length < 2) {
            toast('Please enter your Facebook Page Name.', 'warning');
            if (nameInput) nameInput.focus();
            return;
        }

        let extractedId = '';
        if (rawUrl) {
            if (/^\d{5,30}$/.test(rawUrl)) {
                extractedId = rawUrl;
            } else {
                const profileIdMatch = rawUrl.match(/[?&]id=(\d{5,30})/);
                if (profileIdMatch) {
                    extractedId = profileIdMatch[1];
                } else {
                    const cleanPath = rawUrl.replace(/^https?:\/\/(www\.|m\.|mbasic\.)?facebook\.com\//i, '').split(/[?#]/)[0].replace(/^\/+|\/+$/g, '');
                    const firstSeg = cleanPath.split('/').filter(Boolean)[0] || '';
                    if (firstSeg && firstSeg !== 'pages') {
                        extractedId = 'fb_' + firstSeg.toLowerCase().replace(/[^a-z0-9_.-]/g, '_').slice(0, 60);
                    }
                }
            }
        }
        if (!extractedId) {
            const slug = pageName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48) || String(Date.now());
            extractedId = `fb_page_${slug}`;
        }

        if (rawAdAcc) {
            const cleanDigitsOrId = rawAdAcc.replace(/^act_/i, '').replace(/[^a-zA-Z0-9_-]/g, '');
            if (cleanDigitsOrId) {
                const normalizedAct = `act_${cleanDigitsOrId}`;
                currentAdForm.ad_account_id = normalizedAct;
                discoveredAdAccounts = [
                    { id: normalizedAct, name: `${pageName} Ad Account`, currency: 'INR', has_funding: false },
                    ...(discoveredAdAccounts || []).filter(a => a.id !== normalizedAct)
                ];
                renderModalAdAccounts();
            }
        }

        const newPage = {
            id: extractedId,
            name: pageName,
            category: 'Facebook Page',
            page_url: rawUrl || null,
            picture_url: null,
            instagram_actor_id: null,
            instagram_username: null
        };

        discoveredPages = [newPage, ...(discoveredPages || []).filter(p => String(p.id) !== String(newPage.id))];
        selectedFbPage = newPage;
        renderFbPagesRadioList();
        toggleFbNoPagesHelper(false);
        const closedHelp = document.getElementById('fb-oauth-closed-help');
        if (closedHelp) closedHelp.style.display = 'none';
        if (nameInput) nameInput.value = '';
        if (urlInput) urlInput.value = '';
        if (adAccInput) adAccInput.value = '';
        toast(`Selected "${pageName}". Click "Save & Connect Page" or "Next: Link WhatsApp".`, 'success');
    }
    window.connectManualPageAfterLogin = connectManualPageAfterLogin;

    function applyDiscoveredFacebookAccount(data) {
        selectedFbUserToken = data.access_token || selectedFbUserToken;
        selectedFbUser = data.fb_user || null;
        if (Array.isArray(data.pages) && data.pages.length > 0) {
            discoveredPages = data.pages;
            selectedFbPage = data.pages[0];
            toggleFbNoPagesHelper(false);
        } else {
            discoveredPages = [];
            toggleFbNoPagesHelper(true);
            toast(`Logged in${selectedFbUser?.name ? ` as ${selectedFbUser.name}` : ''}! Grant Pages permission or enter your Page details below.`, 'info');
        }
        if (Array.isArray(data.ad_accounts) && data.ad_accounts.length > 0) {
            discoveredAdAccounts = data.ad_accounts;
            currentAdForm.ad_account_id = data.ad_accounts[0].id;
        }
        if (Array.isArray(data.waba_numbers) && data.waba_numbers.length > 0) {
            discoveredWabaNumbers = data.waba_numbers;
        }
        renderFbLoggedInBanner();
        renderFbPagesRadioList();
        renderModalAdAccounts();
        if (discoveredPages.length > 0) {
            toast(`Logged in as ${selectedFbUser?.name || 'Facebook User'}! Select your Page below.`, 'success');
        }
    }

    function renderFbLoggedInBanner() {
        const banner = document.getElementById('fb-logged-in-banner');
        const avatar = document.getElementById('fb-logged-in-avatar');
        const nameEl = document.getElementById('fb-logged-in-name');
        if (!banner) return;
        if (selectedFbUser) {
            banner.style.display = 'flex';
            if (nameEl) nameEl.textContent = `Logged in as ${selectedFbUser.name}`;
            if (avatar) {
                if (selectedFbUser.picture_url) {
                    avatar.src = selectedFbUser.picture_url;
                    avatar.style.display = 'block';
                } else {
                    avatar.style.display = 'none';
                }
            }
        } else {
            banner.style.display = 'none';
        }
    }

    function renderModalAdAccounts() {
        const wrap = document.getElementById('fb-ad-account-picker-wrap');
        const select = document.getElementById('fb-modal-ad-account-select');
        if (!wrap || !select) return;
        const list = (discoveredAdAccounts && discoveredAdAccounts.length > 0)
            ? discoveredAdAccounts
            : (adsAssets?.ad_accounts || []).filter(a => a.id && a.id !== 'act_default');
        if (list.length === 0) {
            wrap.style.display = 'none';
            return;
        }
        wrap.style.display = 'block';
        select.innerHTML = list.map(a => `
            <option value="${escapeHTML(a.id)}" ${currentAdForm.ad_account_id === a.id ? 'selected' : ''}>
                ${escapeHTML(a.name)} (${escapeHTML(a.currency || 'INR')})
            </option>
        `).join('');
    }

    function onModalAdAccountChange(adAccountId) {
        currentAdForm.ad_account_id = adAccountId;
    }
    window.onModalAdAccountChange = onModalAdAccountChange;

    function renderFbPagesRadioList() {
        const listEl = document.getElementById('fb-pages-radio-list');
        if (!listEl) return;
        const pages = (discoveredPages && discoveredPages.length > 0 ? discoveredPages : (adsAssets?.pages || []))
            .filter(p => p && p.id && p.id !== 'page_default' && !String(p.id).startsWith('waba_auto_'));
        if (!pages || pages.length === 0) {
            selectedFbPage = null;
            listEl.innerHTML = `<div style="text-align:center; padding:1rem; font-size:0.8rem; color:var(--text-muted);">Click "Continue with Facebook" above to load your Facebook Pages.</div>`;
            return;
        }
        if (!selectedFbPage || !pages.some(p => String(p.id) === String(selectedFbPage.id))) {
            selectedFbPage = pages[0];
        }
        listEl.innerHTML = pages.map(p => {
            const isSel = selectedFbPage && String(selectedFbPage.id) === String(p.id);
            const avatarHtml = p.picture_url
                ? `<img src="${escapeHTML(p.picture_url)}" alt="${escapeHTML(p.name)}" style="width:36px; height:36px; border-radius:8px; object-fit:cover; flex-shrink:0;" />`
                : `<div class="smart-fb-page-avatar" style="width:36px; height:36px; font-size:1rem;">${escapeHTML((p.name || 'P').charAt(0).toUpperCase())}</div>`;
            return `
                <div class="smart-page-option ${isSel ? 'selected' : ''}" onclick="selectFbPageFromModal('${escapeHTML(p.id)}')">
                    <input type="radio" name="fb-page-radio" ${isSel ? 'checked' : ''} style="accent-color:var(--primary);" />
                    ${avatarHtml}
                    <div style="min-width:0; flex:1;">
                        <div style="font-weight:700; font-size:0.88rem; color:var(--text-main);">${escapeHTML(p.name)}</div>
                        <div style="font-size:0.74rem; color:var(--text-muted);">
                            ${escapeHTML(p.category || 'Facebook Page')} ${p.instagram_username ? `&bull; @${escapeHTML(p.instagram_username)}` : ''}
                        </div>
                    </div>
                </div>
            `;
        }).join('');
    }

    function selectFbPageFromModal(pageId) {
        const pages = (discoveredPages && discoveredPages.length > 0 ? discoveredPages : (adsAssets?.pages || []))
            .filter(p => p && p.id && p.id !== 'page_default' && !String(p.id).startsWith('waba_auto_'));
        selectedFbPage = pages.find(p => String(p.id) === String(pageId)) || pages[0] || null;
        renderFbPagesRadioList();
    }
    window.selectFbPageFromModal = selectFbPageFromModal;

    async function persistSelectedFacebookPage(page, options = {}) {
        const res = await apiFetch('/api/ads?action=save-integration', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                company_id: getActiveCompanyId(),
                page_id: page.id,
                page_name: page.name,
                page_access_token: page.access_token || null,
                user_access_token: selectedFbUserToken || null,
                fb_user_name: selectedFbUser?.name || null,
                instagram_actor_id: page.instagram_actor_id || null,
                instagram_username: page.instagram_username || null,
                ad_account_id: currentAdForm.ad_account_id || adsAssets?.ad_accounts?.[0]?.id || null,
                ...(options.whatsapp_phone ? { whatsapp_phone: options.whatsapp_phone } : {}),
                ...(options.clear_whatsapp ? { clear_whatsapp: true } : {})
            })
        });
        return res.json();
    }

    async function saveSelectedFbPageOnly(triggerBtn = null) {
        if (!selectedFbPage || !selectedFbPage.id) {
            toast('Please click "Continue with Facebook" and select (or enter) a Facebook Page first.', 'warning');
            return;
        }
        await withButtonLoading(triggerBtn || 'fb-save-page-only-btn', 'Connecting Page...', async () => {
            try {
                const data = await persistSelectedFacebookPage(selectedFbPage, {
                    clear_whatsapp: !adsAssets?.integration?.whatsapp_phone
                });
                if (data.success) {
                    closeSmartModal('fb-connect-modal');
                    await loadAds();
                    toast('Facebook Page connected! You can connect a WhatsApp number to this page anytime.', 'success');
                } else {
                    toast(data.error || 'Failed to save Facebook Page', 'error');
                }
            } catch (err) {
                toast('Error connecting Facebook Page: ' + err.message, 'error');
            }
        });
    }
    window.saveSelectedFbPageOnly = saveSelectedFbPageOnly;

    async function confirmSelectedFbPage(triggerBtn = null) {
        if (!selectedFbPage || !selectedFbPage.id) {
            toast('Please click "Continue with Facebook" and select (or enter) a Facebook Page first.', 'warning');
            return;
        }
        await withButtonLoading(triggerBtn || 'fb-next-wa-btn', 'Saving Page...', async () => {
            try {
                const data = await persistSelectedFacebookPage(selectedFbPage, {
                    clear_whatsapp: !adsAssets?.integration?.whatsapp_phone
                });
                if (!data.success) {
                    toast(data.error || 'Failed to save Facebook Page', 'error');
                    return;
                }
                closeSmartModal('fb-connect-modal');
                await loadAds();
                openWaLinkModal();
            } catch (err) {
                toast('Error saving Facebook Page: ' + err.message, 'error');
            }
        });
    }
    window.confirmSelectedFbPage = confirmSelectedFbPage;

    async function skipWhatsAppLinkForNow(triggerBtn = null) {
        await withButtonLoading(triggerBtn || 'wa-skip-btn', 'Saving...', async () => {
            closeSmartModal('wa-link-modal');
            toast('Facebook Page connected! Click "Connect WhatsApp" anytime to link a number later.', 'info');
            await loadAds();
        });
    }
    window.skipWhatsAppLinkForNow = skipWhatsAppLinkForNow;

    function pickWaModalWabaNumber(phone) {
        const phoneInput = document.getElementById('wa-modal-phone-input');
        if (phoneInput) phoneInput.value = phone;
        document.querySelectorAll('#wa-modal-waba-pills .smart-suggestion-chip').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-phone') === phone);
        });
    }
    window.pickWaModalWabaNumber = pickWaModalWabaNumber;

    function openWaLinkModal() {
        const pageName = selectedFbPage?.name || adsAssets?.integration?.page_name || 'No Facebook Page Selected Yet';
        setText('wa-modal-page-name', pageName);

        const wabaList = getAvailableWabaNumbers();
        const phoneInput = document.getElementById('wa-modal-phone-input');
        const autoNum = adsAssets?.integration?.whatsapp_phone || adsAssets?.integration?.suggested_waba_phone || wabaList[0]?.display_phone_number || '';
        if (phoneInput) phoneInput.value = autoNum;

        const pillsEl = document.getElementById('wa-modal-waba-pills');
        if (pillsEl) {
            if (wabaList.length > 0) {
                pillsEl.innerHTML = wabaList.map(w => `
                    <button type="button" class="smart-suggestion-chip ${w.display_phone_number === autoNum ? 'active' : ''}"
                        data-phone="${escapeHTML(w.display_phone_number)}"
                        onclick="pickWaModalWabaNumber('${escapeHTML(w.display_phone_number)}')">
                        💬 ${escapeHTML(w.display_phone_number)} (${escapeHTML(w.verified_name || 'WABA')})
                    </button>
                `).join('');
            } else {
                pillsEl.innerHTML = '';
            }
        }

        const badge = document.getElementById('wa-modal-waba-badge');
        if (badge) badge.style.display = (adsAssets?.waba_active || wabaList.length > 0) ? 'inline-block' : 'none';

        openSmartModal('wa-link-modal');
    }
    window.openWaLinkModal = openWaLinkModal;

    async function saveWhatsAppFacebookLink(triggerBtn = null) {
        const phoneVal = (document.getElementById('wa-modal-phone-input')?.value || '').trim();
        if (!phoneVal) {
            toast('Please enter your Business WhatsApp Number.', 'warning');
            return;
        }
        await withButtonLoading(triggerBtn || 'wa-save-link-btn', 'Linking Number...', async () => {
            const savedPageId = selectedFbPage?.id || (adsAssets?.integration?.is_connected ? adsAssets.integration.page_id : null);
            const savedPageName = selectedFbPage?.name || (adsAssets?.integration?.is_connected ? adsAssets.integration.page_name : null);

            // If no Facebook Page is selected yet, update only the configured WABA WhatsApp number cleanly
            if (!savedPageId) {
                await switchActiveWabaNumber(phoneVal);
                closeSmartModal('wa-link-modal');
                return;
            }

            const page = selectedFbPage || {
                id: savedPageId,
                name: savedPageName,
                instagram_actor_id: adsAssets?.integration?.instagram_actor_id || null,
                instagram_username: adsAssets?.integration?.instagram_username || null
            };
            try {
                const data = await persistSelectedFacebookPage(page, { whatsapp_phone: phoneVal });
                if (data.success) {
                    closeSmartModal('wa-link-modal');
                    const billingWrap = document.getElementById('ad-thankyou-billing-wrap');
                    const billingLink = document.getElementById('btn-thankyou-billing-link');
                    if (billingLink) billingLink.href = getMetaBillingUrl();
                    if (billingWrap) billingWrap.style.display = 'none';
                    setText('ad-thankyou-message', 'Your Facebook Page & Business WhatsApp number have been linked successfully.');
                    openSmartModal('ad-thankyou-modal');
                    await loadAds();
                } else {
                    toast(data.error || 'Failed to save link', 'error');
                }
            } catch (err) {
                toast('Error linking number: ' + err.message, 'error');
            }
        });
    }
    window.saveWhatsAppFacebookLink = saveWhatsAppFacebookLink;

    function removeFacebookIntegration(triggerBtn = null) {
        const pageName = adsAssets?.integration?.page_name || 'this connected Facebook Page';
        showSmartConfirm({
            title: 'Remove Facebook Page?',
            message: `Are you sure you want to remove "${pageName}"? You can log in with Facebook again anytime to connect a Page or Ad Account.`,
            icon: '🔌',
            confirmText: 'Remove Page',
            confirmClass: 'btn danger',
            loadingText: 'Removing Page...',
            onConfirm: async () => {
                await withButtonLoading(triggerBtn || 'int-fb-remove-btn', 'Removing...', async () => {
                    try {
                        const res = await apiFetch('/api/ads?action=remove-integration', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ company_id: getActiveCompanyId() })
                        });
                        const data = await res.json();
                        if (data.success) {
                            selectedFbPage = null;
                            selectedFbUser = null;
                            selectedFbUserToken = null;
                            discoveredPages = [];
                            discoveredAdAccounts = [];
                            toast('Facebook page removed. You can now link any Facebook account & Page.', 'info');
                            await loadAds();
                        } else {
                            toast(data.error || 'Failed to remove integration', 'error');
                        }
                    } catch (err) {
                        toast('Error removing integration: ' + err.message, 'error');
                    }
                });
            }
        });
    }
    window.removeFacebookIntegration = removeFacebookIntegration;

    // =========================================================================
    // 5. AD DETAIL, PLATFORM SUMMARY & EXTEND AD
    // =========================================================================
    async function openAdDetail(adId, triggerBtn = null) {
        await withButtonLoading(triggerBtn, 'Loading...', async () => {
            switchAdTab('detail');
            const summaryEl = document.getElementById('ad-detail-summary-card');
            if (summaryEl) {
                summaryEl.innerHTML = `<div style="text-align:center; padding:2rem; color:var(--text-muted);"><span class="smart-spinner" style="width:20px;height:20px;display:block;margin:0 auto 0.5rem auto;"></span>Loading campaign insights...</div>`;
            }

            try {
                const res = await apiFetch(`/api/ads?action=detail&id=${adId}&company_id=${getActiveCompanyId()}`);
                const data = await res.json();
                if (!data.success) {
                    if (summaryEl) summaryEl.innerHTML = `<div style="color:var(--error);">${escapeHTML(data.error || 'Failed to load details')}</div>`;
                    return;
                }
                activeDetailAd = data.ad;
                activeDetailPlatforms = data.platforms;
                renderAdDetailSummary();
                switchDetailPlatform('facebook');
            } catch (err) {
                if (summaryEl) summaryEl.innerHTML = `<div style="color:var(--error);">${escapeHTML(err.message)}</div>`;
            }
        });
    }
    window.openAdDetail = openAdDetail;

    function renderAdDetailSummary() {
        const ad = activeDetailAd;
        const summaryEl = document.getElementById('ad-detail-summary-card');
        const topActions = document.getElementById('ad-detail-top-actions');
        if (!ad || !summaryEl) return;

        const isPaused = ad.status === 'PAUSED';
        const startStr = formatShortDate(ad.created_at);
        const endStr = formatShortDate(ad.end_date) || `${ad.duration_days || 17} days`;
        const areas = (ad.targeting && Array.isArray(ad.targeting.target_areas) && ad.targeting.target_areas.length > 0)
            ? ad.targeting.target_areas.join(', ')
            : 'India';

        const statusMsg = isPaused
            ? 'Campaign is currently paused.'
            : (ad.meta_ad_id && !String(ad.meta_ad_id).startsWith('meta_ad_') ? 'Congratulations! Ad Is live' : 'We are reviewing your Ad');

        if (topActions) {
            topActions.innerHTML = `
                <button type="button" class="btn secondary sm" onclick="toggleAdStatus(${ad.id}, '${ad.status}', true, this)">
                    ${isPaused ? '▶ Resume' : '⏸ Pause'}
                </button>
                <button type="button" class="btn secondary sm" style="color:var(--error);" onclick="deleteAd(${ad.id}, true, this)">
                    Delete
                </button>
            `;
        }

        summaryEl.innerHTML = `
            <h3 style="margin:0 0 1rem 0; font-size:1rem;">Campaign Summary</h3>
            <div style="display:flex; gap:1.25rem; flex-wrap:wrap; align-items:flex-start;">
                <div style="width:120px; height:120px; border-radius:14px; background:var(--bg-surface); border:1px solid var(--border); overflow:hidden; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
                    ${ad.media_url ? `<img src="${escapeHTML(ad.media_url)}" style="width:100%; height:100%; object-fit:cover;" alt="Ad"/>` : '<span style="font-size:2.4rem;">📢</span>'}
                </div>
                <div style="flex:1; min-width:240px;">
                    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:0.75rem; padding-bottom:0.85rem; border-bottom:1px solid var(--border);">
                        <div>
                            <div style="font-size:0.72rem; color:var(--text-muted);">Campaign Name</div>
                            <div style="font-weight:700; font-size:0.9rem;">${escapeHTML(ad.name)}</div>
                        </div>
                        <div>
                            <div style="font-size:0.72rem; color:var(--text-muted);">Campaign Duration</div>
                            <div style="font-weight:700; font-size:0.9rem;">${escapeHTML(startStr)} – ${escapeHTML(endStr)}</div>
                        </div>
                        <div>
                            <div style="font-size:0.72rem; color:var(--text-muted);">Total Budget</div>
                            <div style="font-weight:700; font-size:0.9rem;">₹${Number(ad.total_budget || 0).toLocaleString('en-IN')}</div>
                        </div>
                        <div>
                            <div style="font-size:0.72rem; color:var(--text-muted);">Target Areas</div>
                            <div style="font-weight:700; font-size:0.9rem;">${escapeHTML(areas)}</div>
                        </div>
                    </div>

                    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(120px, 1fr)); gap:0.65rem; margin-top:0.85rem;">
                        <div class="smart-ads-kpi-card" style="padding:0.7rem;">
                            <div class="smart-ads-kpi-label">Ad Views</div>
                            <div style="font-size:1.2rem; font-weight:800;">${Number(ad.impressions || 0).toLocaleString('en-IN')}</div>
                        </div>
                        <div class="smart-ads-kpi-card" style="padding:0.7rem;">
                            <div class="smart-ads-kpi-label">Ad Clicks</div>
                            <div style="font-size:1.2rem; font-weight:800;">${Number(ad.clicks || 0).toLocaleString('en-IN')}</div>
                        </div>
                        <div class="smart-ads-kpi-card" style="padding:0.7rem;">
                            <div class="smart-ads-kpi-label">Ad Spends</div>
                            <div style="font-size:1.2rem; font-weight:800;">₹${Number(ad.spend || 0).toLocaleString('en-IN')}</div>
                        </div>
                        <div class="smart-ads-kpi-card" style="padding:0.7rem;">
                            <div class="smart-ads-kpi-label">WhatsApp</div>
                            <div style="font-size:1.2rem; font-weight:800; color:#10b981;">${Number(ad.inbound_leads_count || 0)}</div>
                        </div>
                        <div class="smart-ads-kpi-card" style="padding:0.7rem;">
                            <div class="smart-ads-kpi-label">Status</div>
                            <div style="font-size:0.95rem; font-weight:800; color:${isPaused ? '#f59e0b' : '#10b981'};">${isPaused ? 'Paused' : 'Running'}</div>
                        </div>
                    </div>

                    <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:0.75rem; margin-top:1rem;">
                        <span style="font-size:0.82rem; font-weight:700; padding:0.4rem 0.85rem; border-radius:8px; background:var(--primary-light); color:var(--primary);">
                            ${escapeHTML(statusMsg)}
                        </span>
                        <button type="button" class="smart-btn-primary-sm" onclick="openExtendAdModal(${ad.id})">
                            Extend Ad
                        </button>
                    </div>
                </div>
            </div>
        `;
    }

    function switchDetailPlatform(plat) {
        currentDetailPlatform = plat;
        document.getElementById('detail-plat-btn-facebook')?.classList.toggle('active', plat === 'facebook');
        document.getElementById('detail-plat-btn-instagram')?.classList.toggle('active', plat === 'instagram');

        const body = document.getElementById('ad-detail-platform-body');
        if (!body || !activeDetailPlatforms) return;
        const p = activeDetailPlatforms[plat] || { impressions: 0, clicks: 0, whatsapp: 0, spend: 0 };

        body.innerHTML = `
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:0.85rem;">
                <div class="smart-ads-kpi-card" style="padding:0.85rem;">
                    <div class="smart-ads-kpi-label">👁 Impressions</div>
                    <div style="font-size:1.35rem; font-weight:800; margin-top:0.25rem;">${Number(p.impressions || 0).toLocaleString('en-IN')}</div>
                </div>
                <div class="smart-ads-kpi-card" style="padding:0.85rem;">
                    <div class="smart-ads-kpi-label">🖱️ Clicks</div>
                    <div style="font-size:1.35rem; font-weight:800; margin-top:0.25rem;">${Number(p.clicks || 0).toLocaleString('en-IN')}</div>
                </div>
                <div class="smart-ads-kpi-card" style="padding:0.85rem;">
                    <div class="smart-ads-kpi-label">💬 WhatsApp</div>
                    <div style="font-size:1.35rem; font-weight:800; color:#10b981; margin-top:0.25rem;">${Number(p.whatsapp || 0).toLocaleString('en-IN')}</div>
                </div>
                <div class="smart-ads-kpi-card" style="padding:0.85rem;">
                    <div class="smart-ads-kpi-label">💰 Spends</div>
                    <div style="font-size:1.35rem; font-weight:800; margin-top:0.25rem;">₹${Number(p.spend || 0).toLocaleString('en-IN')}</div>
                </div>
            </div>
        `;
    }
    window.switchDetailPlatform = switchDetailPlatform;

    function openExtendAdModal(adId) {
        const ad = adsList.find(a => a.id === adId) || activeDetailAd;
        extendState = { id: adId, days: 7, budget: 2999 };
        setText('extend-ad-name-label', ad ? ad.name : 'this campaign');
        selectExtendOption(7, 2999);
        openSmartModal('ad-extend-modal');
    }
    window.openExtendAdModal = openExtendAdModal;

    function selectExtendOption(days, budget) {
        extendState.days = days;
        extendState.budget = budget;
        [7, 15, 30].forEach(d => {
            document.getElementById(`extend-opt-${d}`)?.classList.toggle('selected', d === days);
        });
    }
    window.selectExtendOption = selectExtendOption;

    async function submitExtendAd(triggerBtn = null) {
        if (!extendState.id) return;
        await withButtonLoading(triggerBtn || 'btn-submit-extend-ad', 'Extending Ad...', async () => {
            try {
                const res = await apiFetch('/api/ads?action=extend', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        id: extendState.id,
                        extra_days: extendState.days,
                        extra_budget: extendState.budget,
                        company_id: getActiveCompanyId()
                    })
                });
                const data = await res.json();
                if (data.success) {
                    closeSmartModal('ad-extend-modal');
                    toast(`Extended ad by +${extendState.days} days!`, 'success');
                    await loadAds();
                    if (currentTab === 'detail') openAdDetail(extendState.id);
                } else {
                    toast(data.error || 'Failed to extend ad', 'error');
                }
            } catch (err) {
                toast('Error extending ad: ' + err.message, 'error');
            }
        });
    }
    window.submitExtendAd = submitExtendAd;

    async function toggleAdStatus(id, currentStatus, refreshDetail = false, triggerBtn = null) {
        const newStatus = currentStatus === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
        await withButtonLoading(triggerBtn, newStatus === 'ACTIVE' ? 'Resuming...' : 'Pausing...', async () => {
            try {
                const res = await apiFetch('/api/ads?action=toggle', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ id, status: newStatus, company_id: getActiveCompanyId() })
                });
                const data = await res.json();
                if (data.success) {
                    toast(`Campaign ${newStatus === 'ACTIVE' ? 'resumed' : 'paused'}!`, 'success');
                    await loadAds();
                    if (refreshDetail) openAdDetail(id);
                } else {
                    toast(data.error || 'Failed to update status', 'error');
                }
            } catch (err) {
                toast('Error updating status: ' + err.message, 'error');
            }
        });
    }
    window.toggleAdStatus = toggleAdStatus;

    function deleteAd(id, returnToDash = false, triggerBtn = null) {
        const ad = adsList.find(a => a.id === id) || activeDetailAd;
        const adName = ad?.name ? `"${ad.name}"` : 'this Smart Ad campaign';
        showSmartConfirm({
            title: 'Delete Smart Ad Campaign?',
            message: `Are you sure you want to permanently delete ${adName}? This action cannot be undone.`,
            icon: '🗑️',
            confirmText: 'Delete Campaign',
            confirmClass: 'btn danger',
            loadingText: 'Deleting Campaign...',
            onConfirm: async () => {
                await withButtonLoading(triggerBtn, 'Deleting...', async () => {
                    try {
                        const res = await apiFetch('/api/ads?action=delete', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ id, company_id: getActiveCompanyId() })
                        });
                        const data = await res.json();
                        if (data.success) {
                            toast('Ad campaign deleted.', 'info');
                            if (returnToDash) switchAdTab('dashboard');
                            await loadAds();
                        } else {
                            toast(data.error || 'Failed to delete ad', 'error');
                        }
                    } catch (err) {
                        toast('Error deleting ad: ' + err.message, 'error');
                    }
                });
            }
        });
    }
    window.deleteAd = deleteAd;

    // =========================================================================
    // 6. HELP & SHAREABLE INTEGRATION LINK MODALS
    // =========================================================================
    function openAdsHelpModal() {
        openSmartModal('ad-help-modal');
    }
    window.openAdsHelpModal = openAdsHelpModal;

    function openShareIntegrationLinkModal() {
        const input = document.getElementById('ad-share-link-input');
        const link = `${window.location.origin}/?connect_ads=1&company_id=${encodeURIComponent(getActiveCompanyId())}#ads`;
        if (input) input.value = link;
        openSmartModal('ad-share-link-modal');
    }
    window.openShareIntegrationLinkModal = openShareIntegrationLinkModal;

    function copyShareIntegrationLink(triggerBtn = null) {
        copyInputWithFeedback('ad-share-link-input', triggerBtn, 'btn-copy-share-link', 'Integration link copied!');
    }
    window.copyShareIntegrationLink = copyShareIntegrationLink;

    // Escape key closes open Smart Ads modals
    if (typeof document !== 'undefined') {
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                smartConfirmCallback = null;
                document.querySelectorAll('.smart-modal-overlay:not(.hidden)').forEach(m => {
                    m.classList.add('hidden');
                    m.style.display = 'none';
                });
            }
        });
    }

    // Handle shareable integration deep-link (?connect_ads=1) or same-window OAuth callback
    if (typeof window !== 'undefined') {
        setTimeout(async () => {
            try {
                const params = new URLSearchParams(window.location.search || '');
                if (params.get('connect_ads') === '1') {
                    if (typeof window.switchView === 'function') window.switchView('ads');
                    switchAdTab('integrations');
                }
                const storedPayloadRaw = sessionStorage.getItem('inspenox_fb_oauth_payload');
                if (storedPayloadRaw) {
                    sessionStorage.removeItem('inspenox_fb_oauth_payload');
                    const payload = JSON.parse(storedPayloadRaw);
                    if (typeof window.switchView === 'function') window.switchView('ads');
                    switchAdTab('integrations');
                    openSmartModal('fb-connect-modal');
                    if (payload.error) {
                        showFbOAuthError(payload.error_description || payload.error);
                    } else if (payload.code) {
                        await exchangeFbOAuthCode(payload.code, payload.redirect_uri || `${window.location.origin}/fb-callback.html`);
                    } else if (payload.access_token) {
                        await handleVerifiedFbToken(payload.access_token);
                    }
                } else if (window.location.hash && window.location.hash.includes('access_token=')) {
                    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
                    const tok = hashParams.get('access_token');
                    if (tok) {
                        if (typeof window.switchView === 'function') window.switchView('ads');
                        switchAdTab('integrations');
                        openSmartModal('fb-connect-modal');
                        await handleVerifiedFbToken(tok);
                    }
                }
            } catch (e) {}
        }, 300);
    }
})();
