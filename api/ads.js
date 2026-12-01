const { getDb } = require('../lib/db');

function formatIndiaPhone(phone) {
    if (!phone) return '';
    const digits = String(phone).replace(/\D/g, '');
    if (digits.length === 10) return '91' + digits;
    if (digits.length > 10) return '91' + digits.slice(-10);
    return digits;
}

function formatDisplayPhone(phone) {
    const clean = formatIndiaPhone(phone);
    if (clean.length === 12 && clean.startsWith('91')) {
        return `+91 ${clean.slice(2, 7)} ${clean.slice(7)}`;
    }
    return clean ? `+${clean}` : '';
}

async function ensureAdsTables(sql) {
    try {
        await sql`
            CREATE TABLE IF NOT EXISTS meta_ads (
                id SERIAL PRIMARY KEY,
                company_id INT,
                meta_ad_id TEXT UNIQUE,
                meta_campaign_id TEXT,
                meta_adset_id TEXT,
                meta_creative_id TEXT,
                name TEXT NOT NULL,
                ad_account_id TEXT NOT NULL,
                page_id TEXT NOT NULL,
                instagram_actor_id TEXT,
                destination_type TEXT DEFAULT 'WHATSAPP',
                whatsapp_phone_number_id TEXT,
                whatsapp_phone_number TEXT,
                lead_form_id TEXT,
                website_url TEXT,
                headline TEXT,
                primary_text TEXT,
                icebreaker_message TEXT,
                media_url TEXT,
                media_type TEXT DEFAULT 'image',
                daily_budget NUMERIC DEFAULT 0,
                currency TEXT DEFAULT 'INR',
                placements JSONB DEFAULT '["facebook_feed", "instagram_feed"]',
                targeting JSONB DEFAULT '{}',
                status TEXT DEFAULT 'ACTIVE',
                spend NUMERIC DEFAULT 0,
                clicks INT DEFAULT 0,
                impressions INT DEFAULT 0,
                inbound_leads_count INT DEFAULT 0,
                sales_converted_count INT DEFAULT 0,
                created_at TIMESTAMPTZ DEFAULT NOW(),
                updated_at TIMESTAMPTZ DEFAULT NOW()
            );
        `;
        // Existing migrations
        await sql`ALTER TABLE messages ADD COLUMN IF NOT EXISTS meta_ad_id TEXT;`;
        await sql`ALTER TABLE messages ADD COLUMN IF NOT EXISTS meta_referral JSONB;`;
        await sql`ALTER TABLE customers ADD COLUMN IF NOT EXISTS source_ad_id TEXT;`;
        await sql`ALTER TABLE customers ADD COLUMN IF NOT EXISTS deal_value NUMERIC DEFAULT 0;`;

        // Smart Ads 3-Step & Package Migrations
        await sql`ALTER TABLE meta_ads ADD COLUMN IF NOT EXISTS package_id TEXT DEFAULT 'growth';`;
        await sql`ALTER TABLE meta_ads ADD COLUMN IF NOT EXISTS package_name TEXT DEFAULT 'Growth';`;
        await sql`ALTER TABLE meta_ads ADD COLUMN IF NOT EXISTS duration_days INT DEFAULT 17;`;
        await sql`ALTER TABLE meta_ads ADD COLUMN IF NOT EXISTS total_budget NUMERIC DEFAULT 0;`;
        await sql`ALTER TABLE meta_ads ADD COLUMN IF NOT EXISTS end_date TIMESTAMPTZ;`;
        await sql`ALTER TABLE meta_ads ADD COLUMN IF NOT EXISTS custom_design_requested BOOLEAN DEFAULT FALSE;`;
        await sql`ALTER TABLE meta_ads ADD COLUMN IF NOT EXISTS custom_design_notes TEXT;`;
        await sql`ALTER TABLE meta_ads ADD COLUMN IF NOT EXISTS review_stage TEXT DEFAULT 'ready_to_publish';`;
        await sql`ALTER TABLE meta_ads ADD COLUMN IF NOT EXISTS page_name TEXT;`;

        // Company Facebook Page & Auto-WABA Integration Columns
        await sql`ALTER TABLE companies ADD COLUMN IF NOT EXISTS meta_ad_account_id TEXT;`;
        await sql`ALTER TABLE companies ADD COLUMN IF NOT EXISTS meta_page_id TEXT;`;
        await sql`ALTER TABLE companies ADD COLUMN IF NOT EXISTS meta_page_name TEXT;`;
        await sql`ALTER TABLE companies ADD COLUMN IF NOT EXISTS meta_page_access_token TEXT;`;
        await sql`ALTER TABLE companies ADD COLUMN IF NOT EXISTS meta_user_access_token TEXT;`;
        await sql`ALTER TABLE companies ADD COLUMN IF NOT EXISTS meta_instagram_actor_id TEXT;`;
        await sql`ALTER TABLE companies ADD COLUMN IF NOT EXISTS meta_instagram_username TEXT;`;
        await sql`ALTER TABLE companies ADD COLUMN IF NOT EXISTS meta_linked_whatsapp_phone TEXT;`;
        await sql`ALTER TABLE companies ADD COLUMN IF NOT EXISTS meta_fb_connected BOOLEAN DEFAULT FALSE;`;
        await sql`ALTER TABLE companies ADD COLUMN IF NOT EXISTS meta_fb_connected_at TIMESTAMPTZ;`;
        await sql`ALTER TABLE companies ADD COLUMN IF NOT EXISTS meta_app_id TEXT;`;
        await sql`ALTER TABLE companies ADD COLUMN IF NOT EXISTS meta_fb_user_name TEXT;`;

        await sql`
            CREATE TABLE IF NOT EXISTS platform_settings (
                key TEXT PRIMARY KEY,
                value JSONB DEFAULT '{}',
                updated_at TIMESTAMPTZ DEFAULT NOW()
            );
        `;
    } catch (e) {
        console.warn('ensureAdsTables warning in ads.js:', e.message);
    }
}

async function resolveMetaAppConfig(sql, company, env, activeToken) {
    let appId = (company && (company.meta_app_id || company.whatsapp_app_id)) ||
        env.META_APP_ID || env.FACEBOOK_APP_ID || env.WHATSAPP_APP_ID || '';
    let appSecret = env.META_APP_SECRET || env.FACEBOOK_APP_SECRET || '';
    let loginConfigId = env.META_LOGIN_CONFIG_ID || '';

    appId = /^\d{6,30}$/.test(String(appId).trim()) ? String(appId).trim() : null;

    if (!appId || !appSecret || !loginConfigId) {
        try {
            const rows = await sql`SELECT value FROM platform_settings WHERE key = 'meta_oauth_config' LIMIT 1`;
            if (rows.length > 0 && rows[0].value) {
                const cfg = typeof rows[0].value === 'string' ? JSON.parse(rows[0].value) : rows[0].value;
                if (!appId && cfg.meta_app_id && /^\d{6,30}$/.test(String(cfg.meta_app_id).trim())) {
                    appId = String(cfg.meta_app_id).trim();
                }
                if (!appSecret && cfg.meta_app_secret) {
                    appSecret = String(cfg.meta_app_secret).trim();
                }
                if (!loginConfigId && cfg.meta_login_config_id) {
                    loginConfigId = String(cfg.meta_login_config_id).trim();
                }
            }
        } catch (e) {}
    }

    // Check if any company on this multi-tenant platform already saved the platform Meta App ID
    if (!appId) {
        try {
            const sharedRows = await sql`
                SELECT meta_app_id FROM companies
                WHERE meta_app_id IS NOT NULL AND meta_app_id ~ '^[0-9]{6,30}$'
                ORDER BY id ASC LIMIT 1
            `;
            if (sharedRows.length > 0 && sharedRows[0].meta_app_id) {
                appId = String(sharedRows[0].meta_app_id).trim();
            }
        } catch (e) {}
    }

    // Final fallback: auto-discover App ID from company's own Meta token or platform token via Graph API /app
    const lookupToken = activeToken || env.WHATSAPP_ACCESS_TOKEN || null;
    if (!appId && lookupToken) {
        try {
            const appRes = await fetch(`https://graph.facebook.com/v20.0/app?fields=id,name&access_token=${encodeURIComponent(lookupToken)}`);
            const appJson = await appRes.json();
            if (appJson && appJson.id && /^\d{6,30}$/.test(String(appJson.id).trim())) {
                appId = String(appJson.id).trim();
            }
        } catch (e) {}
    }

    return {
        metaAppId: appId,
        metaAppSecret: appSecret || null,
        metaLoginConfigId: loginConfigId || null
    };
}

async function discoverMetaGraphAssets(token) {
    const result = {
        fb_user: null,
        ad_accounts: [],
        pages: [],
        waba_numbers: [],
        has_payment_method: false,
        error: null
    };
    if (!token) return result;

    try {
        // 1. Facebook User / System User Identity
        const meRes = await fetch(`https://graph.facebook.com/v20.0/me?fields=id,name,picture{url}&access_token=${encodeURIComponent(token)}`);
        const meData = await meRes.json();
        if (meData && meData.id && !meData.error) {
            result.fb_user = {
                id: meData.id,
                name: meData.name || 'Facebook Account',
                picture_url: meData.picture?.data?.url || null
            };
        } else if (meData && meData.error) {
            result.error = meData.error.message;
        }
    } catch (e) {
        result.error = e.message;
    }

    try {
        // 2. Ad Accounts
        const adAccRes = await fetch(`https://graph.facebook.com/v20.0/me/adaccounts?fields=id,name,account_status,currency,funding_source_details,balance,amount_spent&limit=50&access_token=${encodeURIComponent(token)}`);
        const adAccData = await adAccRes.json();
        if (adAccData && Array.isArray(adAccData.data)) {
            result.ad_accounts = adAccData.data.map(acc => {
                const hasFunding = !!(acc.funding_source_details && Object.keys(acc.funding_source_details).length > 0);
                const isActive = (acc.account_status === 1);
                if (hasFunding) result.has_payment_method = true;
                return {
                    id: acc.id,
                    name: acc.name || `Ad Account (${acc.id})`,
                    currency: acc.currency || 'INR',
                    account_status: acc.account_status,
                    is_active: isActive,
                    has_funding: hasFunding,
                    funding_display: acc.funding_source_details?.display_string || (hasFunding ? 'Payment Method Linked' : null),
                    has_payment_method: hasFunding,
                    balance: acc.balance ? (Number(acc.balance) / 100) : 0,
                    amount_spent: acc.amount_spent ? (Number(acc.amount_spent) / 100) : 0
                };
            });
        } else if (adAccData && adAccData.error && !result.error) {
            result.error = adAccData.error.message;
        }
    } catch (e) {
        if (!result.error) result.error = e.message;
    }

    const pagesMap = new Map();
    const addPage = (p) => {
        if (!p || !p.id || pagesMap.has(String(p.id))) return;
        pagesMap.set(String(p.id), {
            id: String(p.id),
            name: p.name || `Facebook Page (${p.id})`,
            category: p.category || 'Business Page',
            picture_url: p.picture?.data?.url || p.picture_url || null,
            access_token: p.access_token || null,
            instagram_actor_id: p.instagram_business_account ? p.instagram_business_account.id : (p.instagram_actor_id || null),
            instagram_username: p.instagram_business_account ? p.instagram_business_account.username : (p.instagram_username || null)
        });
    };

    try {
        // 3. Facebook Pages directly managed by the user (/me/accounts)
        const pageRes = await fetch(`https://graph.facebook.com/v20.0/me/accounts?fields=id,name,category,access_token,picture{url},instagram_business_account{id,username}&limit=100&access_token=${encodeURIComponent(token)}`);
        const pageData = await pageRes.json();
        if (pageData && Array.isArray(pageData.data)) {
            pageData.data.forEach(addPage);
        }
    } catch (e) {}

    try {
        // 4. Business Manager owned Pages & WABAs (best-effort if business_management granted)
        const bizRes = await fetch(`https://graph.facebook.com/v20.0/me/businesses?fields=id,name,owned_pages{id,name,category,access_token,picture{url},instagram_business_account{id,username}},owned_whatsapp_business_accounts{id,name,phone_numbers{id,display_phone_number,verified_name,status}}&limit=25&access_token=${encodeURIComponent(token)}`);
        const bizData = await bizRes.json();
        if (bizData && Array.isArray(bizData.data)) {
            bizData.data.forEach(biz => {
                if (biz.owned_pages && Array.isArray(biz.owned_pages.data)) {
                    biz.owned_pages.data.forEach(addPage);
                }
                if (biz.owned_whatsapp_business_accounts && Array.isArray(biz.owned_whatsapp_business_accounts.data)) {
                    biz.owned_whatsapp_business_accounts.data.forEach(waba => {
                        if (waba.phone_numbers && Array.isArray(waba.phone_numbers.data)) {
                            waba.phone_numbers.data.forEach(ph => {
                                result.waba_numbers.push({
                                    waba_id: waba.id,
                                    phone_number_id: ph.id,
                                    display_phone_number: formatDisplayPhone(ph.display_phone_number || ''),
                                    verified_name: ph.verified_name || waba.name || biz.name || 'Business WhatsApp',
                                    status: ph.status || 'CONNECTED'
                                });
                            });
                        }
                    });
                }
            });
        }
    } catch (e) {}

    result.pages = Array.from(pagesMap.values());
    return result;
}

async function discoverWabaNumbers({ isMaster, company, env, wabaId, wabaToken, phoneId }) {
    const wabaNumbers = [];
    const seenIds = new Set();

    const addNumber = (item) => {
        if (!item) return;
        const pid = String(item.phone_number_id || item.id || '').trim();
        const phone = formatDisplayPhone(item.display_phone_number || item.phone || '');
        if (!pid && !phone) return;
        const dedupeKey = pid || phone;
        if (seenIds.has(dedupeKey)) return;
        seenIds.add(dedupeKey);
        wabaNumbers.push({
            phone_number_id: pid,
            display_phone_number: phone || '+91 Registered WABA',
            verified_name: item.verified_name || (company ? company.name : 'Official Business'),
            quality_rating: item.quality_rating || 'GREEN',
            status: item.status || 'CONNECTED',
            is_preverified: true
        });
    };

    // 1. Live Meta WABA Phone Numbers Check (verifies WABA is genuinely active)
    let metaWabaActive = false;
    let wabaBusinessName = null;
    if (wabaId && wabaToken) {
        try {
            const wabaRes = await fetch(`https://graph.facebook.com/v20.0/${wabaId}?fields=id,name&access_token=${encodeURIComponent(wabaToken)}`);
            const wabaJson = await wabaRes.json();
            if (wabaJson && wabaJson.id && !wabaJson.error) {
                metaWabaActive = true;
                wabaBusinessName = wabaJson.name || null;
            }

            const phonesRes = await fetch(`https://graph.facebook.com/v20.0/${wabaId}/phone_numbers?fields=id,display_phone_number,verified_name,quality_rating,status&access_token=${encodeURIComponent(wabaToken)}`);
            const phonesJson = await phonesRes.json();
            if (phonesJson && Array.isArray(phonesJson.data) && phonesJson.data.length > 0) {
                metaWabaActive = true;
                phonesJson.data.forEach(p => addNumber({
                    phone_number_id: p.id,
                    display_phone_number: p.display_phone_number,
                    verified_name: p.verified_name || wabaBusinessName || (company ? company.name : 'Official WABA'),
                    quality_rating: p.quality_rating,
                    status: p.status || 'CONNECTED'
                }));
            }
        } catch (e) {
            console.warn('WABA phone_numbers check error:', e.message);
        }
    }

    // 2. Stored company phone numbers JSON
    if (company && company.whatsapp_phone_numbers) {
        try {
            const extra = typeof company.whatsapp_phone_numbers === 'string'
                ? JSON.parse(company.whatsapp_phone_numbers)
                : company.whatsapp_phone_numbers;
            if (Array.isArray(extra)) {
                extra.forEach(num => addNumber({
                    phone_number_id: num.phone_number_id || num.id,
                    display_phone_number: num.display_phone_number || num.phone,
                    verified_name: num.verified_name || (company ? company.name : 'Business Account'),
                    status: num.status || 'Registered'
                }));
            }
        } catch (e) {}
    }

    // 3. Fallback to primary configured phoneId + company/default phone
    if (phoneId && wabaToken && wabaNumbers.length === 0) {
        addNumber({
            phone_number_id: String(phoneId),
            display_phone_number: (company && company.meta_linked_whatsapp_phone) || (company && company.phone) || (isMaster ? '+91 79816 56294' : ''),
            verified_name: wabaBusinessName || (company ? company.name : 'Inspenox Business'),
            status: 'Registered'
        });
    }

    const wabaActive = Boolean(
        metaWabaActive ||
        (wabaToken && (wabaId || phoneId) && (isMaster || (company && company.subscription_status === 'active')))
    );

    return { wabaNumbers, wabaActive, wabaBusinessName };
}

function normalizeAdAccountId(rawId) {
    const clean = String(rawId || '').trim();
    if (!clean || clean === 'act_default') return '';
    return clean.startsWith('act_') ? clean : `act_${clean}`;
}

function buildMetaBillingUrl(adAccountId) {
    const norm = normalizeAdAccountId(adAccountId).replace(/^act_/, '');
    return norm
        ? `https://business.facebook.com/billing_hub/payment_settings?asset_id=${encodeURIComponent(norm)}`
        : 'https://business.facebook.com/latest/billing_hub/';
}

module.exports = async (req, res) => {
    const env = req.env || process.env || {};
    const sql = getDb(env);
    await ensureAdsTables(sql);

    const query = req.query || {};
    let body = req.body || {};
    if (typeof body === 'string') {
        try { body = JSON.parse(body || '{}'); } catch (e) { body = {}; }
    }

    // Resolve company tenancy
    const rawCompanyId = query.company_id || body.company_id || (req.headers && req.headers['x-company-id']) || null;
    let companyId = 1;
    let company = null;
    let isMaster = false;

    if (rawCompanyId && String(rawCompanyId).trim() !== '' && String(rawCompanyId).trim() !== 'default' && String(rawCompanyId).trim() !== 'parent') {
        const parsed = parseInt(rawCompanyId, 10);
        if (!isNaN(parsed)) companyId = parsed;
    }

    try {
        const cos = await sql`SELECT * FROM companies WHERE id = ${companyId} LIMIT 1`;
        if (cos.length > 0) {
            company = cos[0];
            isMaster = (company.slug && company.slug.toLowerCase() === 'inspenox') ||
                (company.name && company.name.toLowerCase() === 'inspenox') ||
                company.is_parent === true || company.is_master === true;
        } else {
            isMaster = (companyId === 1);
        }
    } catch (e) {
        console.warn('Company fetch error in ads.js:', e.message);
    }

    // Resolve WABA credentials vs Connected Facebook User Token
    const wabaPhoneId = isMaster ? (env.WHATSAPP_PHONE_NUMBER_ID || null) : (company ? company.whatsapp_phone_number_id : null);
    const wabaToken = isMaster ? (env.WHATSAPP_ACCESS_TOKEN || null) : (company ? company.whatsapp_access_token : null);
    const wabaId = isMaster ? (env.WHATSAPP_BUSINESS_ACCOUNT_ID || null) : (company ? company.whatsapp_business_account_id : null);

    // Prefer manually linked Facebook User OAuth Token if present, else automatically use active WABA token!
    const fbUserToken = (company && company.meta_user_access_token) ? company.meta_user_access_token : null;
    const activeToken = fbUserToken || wabaToken || null;

    const { metaAppId, metaAppSecret, metaLoginConfigId } = await resolveMetaAppConfig(sql, company, env, activeToken);

    const action = query.action || body.action || (req.method === 'POST' ? 'create' : 'list');

    // =========================================================================
    // 1. GET ASSETS & AUTO-INTEGRATION STATUS
    // =========================================================================
    if (req.method === 'GET' && (action === 'assets' || action === 'integration-status')) {
        try {
            const { wabaNumbers, wabaActive, wabaBusinessName } = await discoverWabaNumbers({
                isMaster,
                company,
                env,
                wabaId,
                wabaToken,
                phoneId: wabaPhoneId
            });

            // Discover FB account, Pages & Ad Accounts using connected FB token or active WABA token automatically
            const graphAssets = await discoverMetaGraphAssets(activeToken);
            let adAccounts = graphAssets.ad_accounts || [];
            let pages = graphAssets.pages || [];
            let hasPaymentMethod = graphAssets.has_payment_method;
            const metaError = graphAssets.error;

            // Merge any WABA numbers discovered via Facebook Business Manager
            if (Array.isArray(graphAssets.waba_numbers)) {
                graphAssets.waba_numbers.forEach(wn => {
                    if (wn.display_phone_number && !wabaNumbers.some(x => x.phone_number_id === wn.phone_number_id)) {
                        wabaNumbers.push({ ...wn, is_preverified: true });
                    }
                });
            }

            // Determine saved Facebook integration (never fake a default "Test" page from WABA)
            const hasSavedPage = Boolean(company && company.meta_fb_connected && company.meta_page_id && company.meta_page_id !== 'page_default' && !String(company.meta_page_id).startsWith('waba_auto_'));

            // Ensure pages includes the user's saved Facebook Page if connected
            if (hasSavedPage && !pages.some(p => String(p.id) === String(company.meta_page_id))) {
                pages.unshift({
                    id: company.meta_page_id,
                    name: company.meta_page_name || `${company.name} Facebook Page`,
                    category: 'Connected Facebook Page',
                    instagram_actor_id: company.meta_instagram_actor_id || null,
                    instagram_username: company.meta_instagram_username || null
                });
            }

            const primaryPage = hasSavedPage
                ? (pages.find(p => String(p.id) === String(company.meta_page_id)) || {
                    id: company.meta_page_id,
                    name: company.meta_page_name || `${company.name} Page`,
                    instagram_actor_id: company.meta_instagram_actor_id || null,
                    instagram_username: company.meta_instagram_username || null
                })
                : null;

            const primaryWaba = wabaNumbers[0] || null;
            const linkedWhatsappPhone = (company && company.meta_linked_whatsapp_phone) || null;
            const suggestedWabaPhone = (primaryWaba ? primaryWaba.display_phone_number : null) ||
                (company && company.phone ? formatDisplayPhone(company.phone) : null);

            const matchedWaba = wabaNumbers.find(w => formatIndiaPhone(w.display_phone_number) === formatIndiaPhone(linkedWhatsappPhone || suggestedWabaPhone)) || primaryWaba;
            const isConnected = Boolean(hasSavedPage);

            const resolvedAdAccId = normalizeAdAccountId((company && company.meta_ad_account_id) || (adAccounts[0] ? adAccounts[0].id : null));
            const selectedAdAccObj = adAccounts.find(a => normalizeAdAccountId(a.id) === resolvedAdAccId) || adAccounts[0] || null;
            const adAccHasPayment = Boolean(selectedAdAccObj ? selectedAdAccObj.has_funding : hasPaymentMethod);
            const metaBillingUrl = buildMetaBillingUrl(resolvedAdAccId);

            return res.status(200).json({
                success: true,
                waba_active: wabaActive,
                waba_id: wabaId || null,
                waba_business_name: wabaBusinessName || (primaryWaba ? primaryWaba.verified_name : null),
                auto_linked_from_waba: false,
                meta_app_id: metaAppId,
                meta_login_config_id: metaLoginConfigId || env.META_LOGIN_CONFIG_ID || null,
                meta_login_config_id: metaLoginConfigId || env.META_LOGIN_CONFIG_ID || null,
                has_meta_oauth: Boolean(metaAppId),
                has_app_secret: Boolean(metaAppSecret),
                fb_oauth_mode: metaAppSecret ? 'code' : 'token',
                has_meta_token: Boolean(activeToken),
                has_payment_method: adAccHasPayment,
                meta_billing_url: metaBillingUrl,
                meta_error: metaError,
                integration: {
                    is_connected: isConnected,
                    connection_source: hasSavedPage ? 'facebook_oauth' : 'none',
                    fb_user_logged_in: Boolean(fbUserToken),
                    fb_user_name: company?.meta_fb_user_name || (fbUserToken ? graphAssets.fb_user?.name : null) || null,
                    page_id: primaryPage ? primaryPage.id : null,
                    page_name: primaryPage ? primaryPage.name : null,
                    instagram_actor_id: (company && company.meta_instagram_actor_id) || (primaryPage && primaryPage.instagram_actor_id) || null,
                    instagram_username: (company && company.meta_instagram_username) || (primaryPage && primaryPage.instagram_username) || null,
                    ad_account_id: resolvedAdAccId || null,
                    ad_account_name: selectedAdAccObj ? selectedAdAccObj.name : (resolvedAdAccId ? `Ad Account (${resolvedAdAccId})` : null),
                    ad_account_currency: selectedAdAccObj ? (selectedAdAccObj.currency || 'INR') : 'INR',
                    ad_account_has_payment: adAccHasPayment,
                    ad_account_funding_display: selectedAdAccObj ? (selectedAdAccObj.funding_display || null) : null,
                    ad_account_balance: selectedAdAccObj ? Number(selectedAdAccObj.balance || 0) : 0,
                    meta_billing_url: metaBillingUrl,
                    whatsapp_phone: linkedWhatsappPhone,
                    suggested_waba_phone: suggestedWabaPhone,
                    whatsapp_phone_number_id: matchedWaba ? matchedWaba.phone_number_id : (wabaPhoneId || null),
                    connected_at: company?.meta_fb_connected_at || null
                },
                waba_numbers: wabaNumbers,
                ad_accounts: adAccounts,
                pages: pages
            });
        } catch (err) {
            console.error('Error fetching ad assets:', err);
            return res.status(500).json({ error: err.message });
        }
    }

    // =========================================================================
    // 1B. POST SAVE-APP-CONFIG: Save Meta App ID (and optional App Secret) for Facebook Login
    // =========================================================================
    if (req.method === 'POST' && action === 'save-app-config') {
        try {
            const cleanAppId = String(body.meta_app_id || '').trim();
            const cleanSecret = String(body.meta_app_secret || '').trim();
            const cleanConfigId = String(body.meta_login_config_id || '').trim();
            if (!/^\d{6,30}$/.test(cleanAppId)) {
                return res.status(400).json({ error: 'Please enter a valid numeric Meta / Facebook App ID.' });
            }

            const cfgPayload = {
                meta_app_id: cleanAppId,
                ...(cleanSecret ? { meta_app_secret: cleanSecret } : {}),
                ...(cleanConfigId ? { meta_login_config_id: cleanConfigId } : {})
            };

            await sql`
                INSERT INTO platform_settings (key, value, updated_at)
                VALUES ('meta_oauth_config', ${JSON.stringify(cfgPayload)}::jsonb, NOW())
                ON CONFLICT (key) DO UPDATE
                SET value = platform_settings.value || ${JSON.stringify(cfgPayload)}::jsonb,
                    updated_at = NOW()
            `;

            await sql`
                UPDATE companies
                SET meta_app_id = ${cleanAppId}
                WHERE id = ${companyId}
            `;

            return res.status(200).json({
                success: true,
                meta_app_id: cleanAppId,
                meta_login_config_id: cleanConfigId || metaLoginConfigId || null,
                has_app_secret: Boolean(cleanSecret || metaAppSecret),
                fb_oauth_mode: (cleanSecret || metaAppSecret) ? 'code' : 'token'
            });
        } catch (err) {
            return res.status(500).json({ error: err.message });
        }
    }

    // =========================================================================
    // 1C. POST FB-OAUTH-EXCHANGE: Exchange Facebook OAuth Code for User Token + Pages
    // =========================================================================
    if (req.method === 'POST' && action === 'fb-oauth-exchange') {
        try {
            const { code, redirect_uri } = body;
            if (!code) return res.status(400).json({ error: 'OAuth code is required.' });
            if (!metaAppId || !metaAppSecret) {
                return res.status(400).json({ error: 'Meta App ID and App Secret are required for code exchange.' });
            }

            const exUrl = `https://graph.facebook.com/v20.0/oauth/access_token?client_id=${encodeURIComponent(metaAppId)}&redirect_uri=${encodeURIComponent(redirect_uri)}&client_secret=${encodeURIComponent(metaAppSecret)}&code=${encodeURIComponent(code)}`;
            const exRes = await fetch(exUrl);
            const exJson = await exRes.json();
            if (!exJson || !exJson.access_token) {
                return res.status(400).json({ error: exJson?.error?.message || 'Facebook code exchange failed.' });
            }

            let userToken = exJson.access_token;
            // Attempt upgrade to 60-day long-lived user token
            try {
                const llUrl = `https://graph.facebook.com/v20.0/oauth/access_token?grant_type=fb_exchange_token&client_id=${encodeURIComponent(metaAppId)}&client_secret=${encodeURIComponent(metaAppSecret)}&fb_exchange_token=${encodeURIComponent(userToken)}`;
                const llRes = await fetch(llUrl);
                const llJson = await llRes.json();
                if (llJson && llJson.access_token) userToken = llJson.access_token;
            } catch (e) {}

            const graphAssets = await discoverMetaGraphAssets(userToken);
            return res.status(200).json({
                success: true,
                fb_user: graphAssets.fb_user,
                pages: graphAssets.pages,
                ad_accounts: graphAssets.ad_accounts,
                waba_numbers: graphAssets.waba_numbers,
                access_token: userToken
            });
        } catch (err) {
            return res.status(500).json({ error: err.message });
        }
    }

    // =========================================================================
    // 2. POST VERIFY-FB-TOKEN: Exchange / Validate Facebook User Token & Fetch Pages
    // =========================================================================
    if (req.method === 'POST' && action === 'verify-fb-token') {
        try {
            const { access_token } = body;
            let cleanToken = String(access_token || '').trim();
            if (!cleanToken) {
                return res.status(400).json({ error: 'Facebook access token is required.' });
            }

            // Optionally exchange short-lived token for 60-day token if App Secret is available
            if (metaAppId && metaAppSecret) {
                try {
                    const llUrl = `https://graph.facebook.com/v20.0/oauth/access_token?grant_type=fb_exchange_token&client_id=${encodeURIComponent(metaAppId)}&client_secret=${encodeURIComponent(metaAppSecret)}&fb_exchange_token=${encodeURIComponent(cleanToken)}`;
                    const llRes = await fetch(llUrl);
                    const llJson = await llRes.json();
                    if (llJson && llJson.access_token) cleanToken = llJson.access_token;
                } catch (e) {}
            }

            const graphAssets = await discoverMetaGraphAssets(cleanToken);
            if (graphAssets.error && (!graphAssets.pages || graphAssets.pages.length === 0) && !graphAssets.fb_user) {
                return res.status(400).json({ error: `Facebook API Error: ${graphAssets.error}` });
            }

            return res.status(200).json({
                success: true,
                fb_user: graphAssets.fb_user,
                pages: graphAssets.pages,
                ad_accounts: graphAssets.ad_accounts,
                waba_numbers: graphAssets.waba_numbers,
                access_token: cleanToken
            });
        } catch (err) {
            return res.status(500).json({ error: err.message });
        }
    }

    // =========================================================================
    // 3. POST SAVE-INTEGRATION: Link Facebook Page + Business WhatsApp Number
    // =========================================================================
    if (req.method === 'POST' && action === 'save-integration') {
        try {
            const {
                page_id,
                page_name,
                page_access_token,
                user_access_token,
                fb_user_name,
                ad_account_id,
                instagram_actor_id,
                instagram_username,
                whatsapp_phone,
                clear_whatsapp
            } = body;

            const formattedWaPhone = clear_whatsapp
                ? null
                : (whatsapp_phone ? formatDisplayPhone(whatsapp_phone) : (company?.meta_linked_whatsapp_phone || null));
            const resolvedPageId = page_id || company?.meta_page_id || 'page_default';
            const resolvedPageName = page_name || company?.meta_page_name || (company ? `${company.name} Facebook Page` : 'Business Page');

            await sql`
                UPDATE companies
                SET meta_page_id = ${resolvedPageId},
                    meta_page_name = ${resolvedPageName},
                    meta_page_access_token = COALESCE(${page_access_token || null}, meta_page_access_token),
                    meta_user_access_token = COALESCE(${user_access_token || null}, meta_user_access_token),
                    meta_fb_user_name = COALESCE(${fb_user_name || null}, meta_fb_user_name),
                    meta_ad_account_id = COALESCE(${ad_account_id || null}, meta_ad_account_id),
                    meta_instagram_actor_id = COALESCE(${instagram_actor_id || null}, meta_instagram_actor_id),
                    meta_instagram_username = COALESCE(${instagram_username || null}, meta_instagram_username),
                    meta_linked_whatsapp_phone = ${formattedWaPhone},
                    meta_fb_connected = TRUE,
                    meta_fb_connected_at = NOW()
                WHERE id = ${companyId}
            `;

            return res.status(200).json({
                success: true,
                page_id: resolvedPageId,
                page_name: resolvedPageName,
                whatsapp_phone: formattedWaPhone
            });
        } catch (err) {
            console.error('Error saving integration:', err);
            return res.status(500).json({ error: err.message });
        }
    }

    // =========================================================================
    // 4. POST REMOVE-INTEGRATION: Unlink Facebook Page
    // =========================================================================
    if (req.method === 'POST' && action === 'remove-integration') {
        try {
            await sql`
                UPDATE companies
                SET meta_page_id = NULL,
                    meta_page_name = NULL,
                    meta_page_access_token = NULL,
                    meta_user_access_token = NULL,
                    meta_fb_user_name = NULL,
                    meta_ad_account_id = NULL,
                    meta_instagram_actor_id = NULL,
                    meta_instagram_username = NULL,
                    meta_linked_whatsapp_phone = NULL,
                    meta_fb_connected = FALSE,
                    meta_fb_connected_at = NULL
                WHERE id = ${companyId}
            `;
            return res.status(200).json({ success: true });
        } catch (err) {
            return res.status(500).json({ error: err.message });
        }
    }

    // =========================================================================
    // 4B. POST SWITCH-WABA: Switch Active Business WhatsApp Number Independently
    // =========================================================================
    if (req.method === 'POST' && action === 'switch-waba') {
        try {
            const { whatsapp_phone, whatsapp_phone_number_id } = body;
            const formattedWaPhone = whatsapp_phone ? formatDisplayPhone(whatsapp_phone) : null;
            if (!formattedWaPhone) {
                return res.status(400).json({ error: 'Valid WhatsApp number is required.' });
            }
            await sql`
                UPDATE companies
                SET meta_linked_whatsapp_phone = ${formattedWaPhone}
                WHERE id = ${companyId}
            `;
            return res.status(200).json({
                success: true,
                whatsapp_phone: formattedWaPhone,
                whatsapp_phone_number_id: whatsapp_phone_number_id || null
            });
        } catch (err) {
            return res.status(500).json({ error: err.message });
        }
    }

    // =========================================================================
    // 4C. POST SWITCH-AD-ACCOUNT: Select Meta Ad Account for Direct Meta Billing
    // =========================================================================
    if (req.method === 'POST' && action === 'switch-ad-account') {
        try {
            const cleanAdAcc = normalizeAdAccountId(body.ad_account_id);
            if (!cleanAdAcc) {
                return res.status(400).json({ error: 'Valid Meta Ad Account ID (e.g. act_123456) is required.' });
            }
            await sql`
                UPDATE companies
                SET meta_ad_account_id = ${cleanAdAcc}
                WHERE id = ${companyId}
            `;
            return res.status(200).json({
                success: true,
                ad_account_id: cleanAdAcc,
                meta_billing_url: buildMetaBillingUrl(cleanAdAcc)
            });
        } catch (err) {
            return res.status(500).json({ error: err.message });
        }
    }

    // =========================================================================
    // 5. GET LIST: Ads Dashboard & Conversion Performance
    // =========================================================================
    if (req.method === 'GET' && action === 'list') {
        try {
            const ads = await sql`
                SELECT 
                    a.*,
                    COALESCE(
                        (SELECT COUNT(*) FROM customers c WHERE c.source_ad_id = a.meta_ad_id AND c.company_id = a.company_id),
                        a.inbound_leads_count,
                        0
                    ) AS total_inbound_leads,
                    COALESCE(
                        (SELECT COUNT(*) FROM customers c WHERE c.source_ad_id = a.meta_ad_id AND c.company_id = a.company_id AND c.status = 'Converted'),
                        a.sales_converted_count,
                        0
                    ) AS total_sales_converted,
                    COALESCE(
                        (SELECT SUM(deal_value) FROM customers c WHERE c.source_ad_id = a.meta_ad_id AND c.company_id = a.company_id AND c.status = 'Converted'),
                        0
                    ) AS total_revenue
                FROM meta_ads a
                WHERE a.company_id = ${companyId}
                ORDER BY a.created_at DESC
            `;

            let totalSpend = 0;
            let totalClicks = 0;
            let totalImpressions = 0;
            let totalLeads = 0;
            let totalConverted = 0;
            let totalRevenue = 0;

            const enrichedAds = ads.map(ad => {
                const spend = parseFloat(ad.spend || 0);
                const clicks = parseInt(ad.clicks || 0, 10);
                const impressions = parseInt(ad.impressions || 0, 10);
                const leads = parseInt(ad.total_inbound_leads || 0, 10);
                const converted = parseInt(ad.total_sales_converted || 0, 10);
                const revenue = parseFloat(ad.total_revenue || 0);
                const durationDays = parseInt(ad.duration_days || 17, 10) || 17;
                const totalBudget = parseFloat(ad.total_budget || (parseFloat(ad.daily_budget || 0) * durationDays) || 0);
                const remainingBudget = Math.max(0, totalBudget - spend);

                totalSpend += spend;
                totalClicks += clicks;
                totalImpressions += impressions;
                totalLeads += leads;
                totalConverted += converted;
                totalRevenue += revenue;

                const cpc = clicks > 0 ? (spend / clicks).toFixed(2) : '0.00';
                const cpl = leads > 0 ? (spend / leads).toFixed(2) : '0.00';
                const conversionRate = leads > 0 ? ((converted / leads) * 100).toFixed(1) : '0.0';
                const roas = spend > 0 ? (revenue / spend).toFixed(1) : (revenue > 0 ? '10.0' : '0.0');

                return {
                    ...ad,
                    spend,
                    clicks,
                    impressions,
                    duration_days: durationDays,
                    total_budget: totalBudget,
                    remaining_budget: remainingBudget,
                    inbound_leads_count: leads,
                    sales_converted_count: converted,
                    total_revenue: revenue,
                    cpc,
                    cpl,
                    conversion_rate: conversionRate,
                    roas
                };
            });

            const overallRoas = totalSpend > 0 ? (totalRevenue / totalSpend).toFixed(1) : (totalRevenue > 0 ? '10.0' : '0.0');
            const overallConversionRate = totalLeads > 0 ? ((totalConverted / totalLeads) * 100).toFixed(1) : '0.0';

            return res.status(200).json({
                success: true,
                ads: enrichedAds,
                summary: {
                    total_campaigns: enrichedAds.length,
                    total_spend: totalSpend,
                    total_clicks: totalClicks,
                    total_impressions: totalImpressions,
                    total_inbound_leads: totalLeads,
                    total_sales_converted: totalConverted,
                    total_revenue: totalRevenue,
                    overall_conversion_rate: overallConversionRate,
                    overall_roas: overallRoas
                }
            });
        } catch (err) {
            console.error('Error listing ads:', err);
            return res.status(500).json({ error: err.message });
        }
    }

    // =========================================================================
    // 6. GET DETAIL: Single Campaign Platform-Wise Summary
    // =========================================================================
    if (req.method === 'GET' && action === 'detail') {
        try {
            const adId = parseInt(query.id, 10);
            if (!adId) return res.status(400).json({ error: 'Ad id is required' });

            const rows = await sql`
                SELECT 
                    a.*,
                    COALESCE(
                        (SELECT COUNT(*) FROM customers c WHERE c.source_ad_id = a.meta_ad_id AND c.company_id = a.company_id),
                        a.inbound_leads_count,
                        0
                    ) AS total_inbound_leads
                FROM meta_ads a
                WHERE a.id = ${adId} AND a.company_id = ${companyId}
                LIMIT 1
            `;
            if (rows.length === 0) return res.status(404).json({ error: 'Ad campaign not found' });

            const ad = rows[0];
            const spend = parseFloat(ad.spend || 0);
            const clicks = parseInt(ad.clicks || 0, 10);
            const impressions = parseInt(ad.impressions || 0, 10);
            const leads = parseInt(ad.total_inbound_leads || 0, 10);
            const durationDays = parseInt(ad.duration_days || 17, 10) || 17;
            const totalBudget = parseFloat(ad.total_budget || (parseFloat(ad.daily_budget || 0) * durationDays) || 0);

            // Split cleanly across Facebook & Instagram if live Meta insights aren't fetched
            let fbStats = { impressions: Math.round(impressions * 0.55), clicks: Math.round(clicks * 0.55), whatsapp: Math.round(leads * 0.55), spend: +(spend * 0.55).toFixed(2) };
            let igStats = { impressions: impressions - fbStats.impressions, clicks: clicks - fbStats.clicks, whatsapp: leads - fbStats.whatsapp, spend: +(spend - fbStats.spend).toFixed(2) };

            if (activeToken && ad.meta_ad_id && !String(ad.meta_ad_id).startsWith('meta_ad_')) {
                try {
                    const insRes = await fetch(`https://graph.facebook.com/v20.0/${ad.meta_ad_id}/insights?fields=impressions,clicks,spend&breakdowns=publisher_platform&access_token=${encodeURIComponent(activeToken)}`);
                    const insJson = await insRes.json();
                    if (insJson && Array.isArray(insJson.data)) {
                        insJson.data.forEach(row => {
                            if (row.publisher_platform === 'facebook') {
                                fbStats.impressions = parseInt(row.impressions || 0, 10);
                                fbStats.clicks = parseInt(row.clicks || 0, 10);
                                fbStats.spend = parseFloat(row.spend || 0);
                            } else if (row.publisher_platform === 'instagram') {
                                igStats.impressions = parseInt(row.impressions || 0, 10);
                                igStats.clicks = parseInt(row.clicks || 0, 10);
                                igStats.spend = parseFloat(row.spend || 0);
                            }
                        });
                    }
                } catch (e) {}
            }

            return res.status(200).json({
                success: true,
                ad: {
                    ...ad,
                    spend,
                    clicks,
                    impressions,
                    inbound_leads_count: leads,
                    duration_days: durationDays,
                    total_budget: totalBudget,
                    remaining_budget: Math.max(0, totalBudget - spend)
                },
                platforms: {
                    facebook: fbStats,
                    instagram: igStats
                }
            });
        } catch (err) {
            return res.status(500).json({ error: err.message });
        }
    }

    // =========================================================================
    // 7. POST CREATE: Publish 3-Step Smart Ad Campaign
    // =========================================================================
    if (req.method === 'POST' && action === 'create') {
        try {
            const {
                name,
                package_id = 'growth',
                package_name = 'Growth',
                duration_days = 17,
                total_budget,
                daily_budget,
                ad_account_id,
                page_id,
                page_name,
                instagram_actor_id,
                destination_type = 'WHATSAPP',
                whatsapp_phone_number,
                whatsapp_phone_number_id,
                lead_form_id,
                website_url,
                headline,
                primary_text,
                icebreaker_message,
                media_url,
                media_type = 'image',
                custom_design_requested = false,
                custom_design_notes = '',
                currency = 'INR',
                placements = ['facebook_feed', 'instagram_feed'],
                targeting = {}
            } = body;

            const days = Math.max(1, parseInt(duration_days, 10) || 17);
            const resolvedTotalBudget = parseFloat(total_budget || 0) || (parseFloat(daily_budget || 500) * days);
            const resolvedDailyBudget = parseFloat(daily_budget || 0) || Math.max(100, Math.round(resolvedTotalBudget / days));
            const campaignName = (name && String(name).trim())
                ? String(name).trim()
                : `WhatsApp (${new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })})`;

            const rawWaPhone = whatsapp_phone_number || company?.meta_linked_whatsapp_phone || company?.phone || (isMaster ? '917981656294' : '');
            const cleanPhone = rawWaPhone ? formatIndiaPhone(rawWaPhone) : '';
            if (destination_type === 'WHATSAPP' && !cleanPhone) {
                return res.status(400).json({
                    error: 'Please connect your Business WhatsApp number to launch Click-to-WhatsApp ads (go to Integrations → Connect WhatsApp).',
                    needs_whatsapp_link: true
                });
            }
            const cleanPhoneId = whatsapp_phone_number_id || wabaPhoneId || (isMaster ? '1154537094401525' : '');
            const cleanAdAcc = normalizeAdAccountId(ad_account_id || company?.meta_ad_account_id) || 'act_default';
            const cleanPageId = page_id || company?.meta_page_id || 'page_default';
            const resolvedPageName = page_name || company?.meta_page_name || (company ? company.name : 'Business Page');

            let metaAdId = `meta_ad_${Date.now()}`;
            let metaCampaignId = `meta_cmp_${Date.now()}`;
            let metaAdsetId = `meta_adset_${Date.now()}`;
            let metaCreativeId = `meta_cr_${Date.now()}`;
            let metaLiveCreated = false;
            let metaApiError = null;

            // Attempt Live Meta Graph API Publication if valid token & real ad account provided
            if (activeToken && cleanAdAcc !== 'act_default' && cleanAdAcc.startsWith('act_') && cleanPageId && !String(cleanPageId).startsWith('page_default') && !String(cleanPageId).startsWith('waba_auto_')) {
                try {
                    const cmpRes = await fetch(`https://graph.facebook.com/v20.0/${cleanAdAcc}/campaigns`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            name: campaignName,
                            objective: 'OUTCOME_ENGAGEMENT',
                            status: 'ACTIVE',
                            special_ad_categories: ['NONE'],
                            access_token: activeToken
                        })
                    });
                    const cmpJson = await cmpRes.json();
                    if (cmpJson && cmpJson.id) {
                        metaCampaignId = cmpJson.id;

                        const budgetPaise = Math.round(resolvedDailyBudget * 100);
                        const genderList = targeting.gender === 'MALE' ? [1] : (targeting.gender === 'FEMALE' ? [2] : undefined);
                        const metaTargeting = {
                            geo_locations: { countries: [targeting.country || 'IN'] },
                            age_min: targeting.age_min || 18,
                            age_max: targeting.age_max || 65
                        };
                        if (genderList) metaTargeting.genders = genderList;

                        const adsetPayload = {
                            name: `${campaignName} - Ad Set`,
                            campaign_id: metaCampaignId,
                            optimization_goal: 'CONVERSATIONS',
                            destination_type: (destination_type === 'WHATSAPP') ? 'WHATSAPP' : (destination_type === 'INSTAGRAM_DIRECT' ? 'INSTAGRAM_DIRECT' : 'MESSENGER'),
                            billing_event: 'IMPRESSIONS',
                            daily_budget: budgetPaise > 10000 ? budgetPaise : 50000,
                            promoted_object: { page_id: cleanPageId },
                            status: 'ACTIVE',
                            targeting: metaTargeting,
                            access_token: activeToken
                        };

                        const adsetRes = await fetch(`https://graph.facebook.com/v20.0/${cleanAdAcc}/adsets`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify(adsetPayload)
                        });
                        const adsetJson = await adsetRes.json();
                        if (adsetJson && adsetJson.id) {
                            metaAdsetId = adsetJson.id;

                            const prefillMsg = icebreaker_message || `Hi, I saw your ad on Facebook/Instagram and want to know more about ${campaignName}.`;
                            const waUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(prefillMsg)}`;

                            const creativePayload = {
                                name: `${campaignName} - Creative`,
                                object_story_spec: {
                                    page_id: cleanPageId,
                                    instagram_actor_id: instagram_actor_id || company?.meta_instagram_actor_id || undefined,
                                    link_data: {
                                        message: primary_text || `Connect with ${resolvedPageName} directly on WhatsApp!`,
                                        link: (destination_type === 'WHATSAPP') ? waUrl : (website_url || 'https://inspenox.in'),
                                        name: headline || 'Chat with us on WhatsApp',
                                        call_to_action: {
                                            type: (destination_type === 'WHATSAPP') ? 'SEND_WHATSAPP_MESSAGE' : 'LEARN_MORE',
                                            value: { link: (destination_type === 'WHATSAPP') ? waUrl : (website_url || 'https://inspenox.in') }
                                        }
                                    }
                                },
                                access_token: activeToken
                            };

                            const crRes = await fetch(`https://graph.facebook.com/v20.0/${cleanAdAcc}/adcreatives`, {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify(creativePayload)
                            });
                            const crJson = await crRes.json();
                            if (crJson && crJson.id) {
                                metaCreativeId = crJson.id;
                                const adRes = await fetch(`https://graph.facebook.com/v20.0/${cleanAdAcc}/ads`, {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({
                                        name: campaignName,
                                        adset_id: metaAdsetId,
                                        creative: { creative_id: metaCreativeId },
                                        status: 'ACTIVE',
                                        access_token: activeToken
                                    })
                                });
                                const adJson = await adRes.json();
                                if (adJson && adJson.id) {
                                    metaAdId = adJson.id;
                                    metaLiveCreated = true;
                                } else {
                                    metaApiError = adJson.error ? adJson.error.message : 'Error creating final ad';
                                }
                            } else {
                                metaApiError = crJson.error ? crJson.error.message : 'Error creating creative';
                            }
                        } else {
                            metaApiError = adsetJson.error ? adsetJson.error.message : 'Error creating ad set';
                        }
                    } else {
                        metaApiError = cmpJson.error ? cmpJson.error.message : 'Error creating campaign';
                    }
                } catch (apiErr) {
                    console.warn('Meta API execution warning:', apiErr.message);
                    metaApiError = apiErr.message;
                }
            }

            const reviewStage = (custom_design_requested && !media_url)
                ? 'requirement_pending'
                : (metaLiveCreated ? 'in_review' : 'ready_to_publish');

            const endDate = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();

            const inserted = await sql`
                INSERT INTO meta_ads (
                    company_id,
                    meta_ad_id,
                    meta_campaign_id,
                    meta_adset_id,
                    meta_creative_id,
                    name,
                    ad_account_id,
                    page_id,
                    page_name,
                    instagram_actor_id,
                    destination_type,
                    whatsapp_phone_number_id,
                    whatsapp_phone_number,
                    lead_form_id,
                    website_url,
                    headline,
                    primary_text,
                    icebreaker_message,
                    media_url,
                    media_type,
                    package_id,
                    package_name,
                    duration_days,
                    total_budget,
                    daily_budget,
                    end_date,
                    custom_design_requested,
                    custom_design_notes,
                    review_stage,
                    currency,
                    placements,
                    targeting,
                    status
                ) VALUES (
                    ${companyId},
                    ${metaAdId},
                    ${metaCampaignId},
                    ${metaAdsetId},
                    ${metaCreativeId},
                    ${campaignName},
                    ${cleanAdAcc},
                    ${cleanPageId},
                    ${resolvedPageName},
                    ${instagram_actor_id || company?.meta_instagram_actor_id || null},
                    ${destination_type},
                    ${cleanPhoneId},
                    ${cleanPhone},
                    ${lead_form_id || null},
                    ${website_url || null},
                    ${headline || 'Chat with us on WhatsApp'},
                    ${primary_text || ''},
                    ${icebreaker_message || ''},
                    ${media_url || null},
                    ${media_type},
                    ${package_id},
                    ${package_name},
                    ${days},
                    ${resolvedTotalBudget},
                    ${resolvedDailyBudget},
                    ${endDate}::timestamptz,
                    ${Boolean(custom_design_requested)},
                    ${custom_design_notes || ''},
                    ${reviewStage},
                    ${currency || 'INR'},
                    ${JSON.stringify(placements)}::jsonb,
                    ${JSON.stringify(targeting)}::jsonb,
                    'ACTIVE'
                )
                RETURNING *
            `;

            const metaPaymentRequired = Boolean(metaApiError && /payment|funding|billing|card|balance|credit|1359|2446/i.test(String(metaApiError)));
            return res.status(200).json({
                success: true,
                ad: inserted[0],
                meta_live_published: metaLiveCreated,
                meta_ad_id: metaAdId,
                meta_error: metaApiError,
                meta_payment_required: metaPaymentRequired,
                meta_billing_url: buildMetaBillingUrl(cleanAdAcc)
            });
        } catch (err) {
            console.error('Error creating ad:', err);
            return res.status(500).json({ error: err.message });
        }
    }

    // =========================================================================
    // 8. POST EXTEND: Extend Ad Duration & Budget
    // =========================================================================
    if (req.method === 'POST' && action === 'extend') {
        try {
            const { id, extra_days = 7, extra_budget = 2999 } = body;
            if (!id) return res.status(400).json({ error: 'Ad id is required' });

            const existing = await sql`SELECT * FROM meta_ads WHERE id = ${id} AND company_id = ${companyId} LIMIT 1`;
            if (existing.length === 0) return res.status(404).json({ error: 'Ad not found' });

            const ad = existing[0];
            const addDays = Math.max(1, parseInt(extra_days, 10) || 7);
            const addBudget = Math.max(0, parseFloat(extra_budget) || 0);
            const newDays = (parseInt(ad.duration_days || 7, 10) || 7) + addDays;
            const currentTotal = parseFloat(ad.total_budget || 0) || (parseFloat(ad.daily_budget || 0) * (parseInt(ad.duration_days || 7, 10) || 7));
            const newTotal = currentTotal + addBudget;
            const baseEnd = ad.end_date ? new Date(ad.end_date) : new Date();
            const newEnd = new Date(baseEnd.getTime() + addDays * 24 * 60 * 60 * 1000).toISOString();

            const updated = await sql`
                UPDATE meta_ads
                SET duration_days = ${newDays},
                    total_budget = ${newTotal},
                    end_date = ${newEnd}::timestamptz,
                    status = 'ACTIVE',
                    updated_at = NOW()
                WHERE id = ${id} AND company_id = ${companyId}
                RETURNING *
            `;
            return res.status(200).json({ success: true, ad: updated[0] });
        } catch (err) {
            return res.status(500).json({ error: err.message });
        }
    }

    // =========================================================================
    // 9. POST TOGGLE: Pause or Resume Ad
    // =========================================================================
    if (req.method === 'POST' && action === 'toggle') {
        try {
            const { id, status } = body;
            if (!id || !status) return res.status(400).json({ error: 'id and status required' });

            const newStatus = (status === 'ACTIVE') ? 'ACTIVE' : 'PAUSED';
            const updated = await sql`
                UPDATE meta_ads 
                SET status = ${newStatus}, updated_at = NOW() 
                WHERE id = ${id} AND company_id = ${companyId}
                RETURNING *
            `;

            if (updated.length > 0 && activeToken && updated[0].meta_ad_id && !updated[0].meta_ad_id.startsWith('meta_ad_')) {
                try {
                    await fetch(`https://graph.facebook.com/v20.0/${updated[0].meta_ad_id}`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ status: newStatus, access_token: activeToken })
                    });
                } catch (e) {}
            }

            return res.status(200).json({ success: true, ad: updated[0] });
        } catch (err) {
            console.error('Error toggling ad:', err);
            return res.status(500).json({ error: err.message });
        }
    }

    // =========================================================================
    // 10. POST DELETE: Archive / Remove Ad
    // =========================================================================
    if (req.method === 'POST' && action === 'delete') {
        try {
            const { id } = body;
            if (!id) return res.status(400).json({ error: 'id is required' });

            await sql`
                DELETE FROM meta_ads 
                WHERE id = ${id} AND company_id = ${companyId}
            `;

            return res.status(200).json({ success: true });
        } catch (err) {
            console.error('Error deleting ad:', err);
            return res.status(500).json({ error: err.message });
        }
    }

    return res.status(405).json({ error: 'Method Not Allowed' });
};
