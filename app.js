/* NARU HIGURE FILE HUB — compatible with the supplied index.html and Supabase schema */
(() => {
  'use strict';

  const SUPABASE_URL = 'https://vmiihzuzdiheyrhmpcor.supabase.co';
  // This is the project's public publishable key already used by the supplied index.html.
  // Never put a Supabase service-role/secret key in browser code.
  const SUPABASE_KEY = 'sb_publishable_gwSGws_4eY2lbP4fsnHUqw_EoVMnTov';
  const FILE_BUCKET = 'vpn-files';
  const AVATAR_BUCKET = 'profile-avatars';
  const $ = (id) => document.getElementById(id);
  const requiredIds = ['file-list', 'upload-form', 'community-form', 'community-messages', 'profile-form'];
  if (requiredIds.some((id) => !$(id))) {
    console.error('NARU HUB: The page HTML does not match the expected File Hub layout.');
    return;
  }
  if (!window.supabase?.createClient) {
    $('file-list').textContent = 'Supabase did not load. Check your internet connection and refresh.';
    return;
  }

  const db = window.naruSupabase || window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  window.naruSupabase = db;
  const viewedThisPage = new Set();
  let currentUser = null;
  let isAdmin = false;
  let selectedCountry = 'Zimbabwe';
  let selectedApp = 'All applications';
  let selectedNetwork = 'All networks';
  let allApprovedFiles = [];
  let configSearch = '';
  let notificationsBound = false;
  let selectedDetailFile = null;
  let activeInboxFilter = 'all';
  let activeSavedTab = 'bookmarks';
  const savedIds = new Set(JSON.parse(localStorage.getItem('naru-vpn-saved') || '[]'));
  const downloadedIds = new Set(JSON.parse(localStorage.getItem('naru-vpn-downloads') || '[]'));
  const saveBookmarks = () => localStorage.setItem('naru-vpn-saved', JSON.stringify([...savedIds]));

  const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
  const setText = (id, value) => { if ($(id)) $(id).textContent = value; };
  const status = (id, message) => setText(id, message);

  // Add country controls inside the existing panels; no page redesign is needed.
  function ensureCountryControls() {
    const filePanel = $('file-list').parentElement;
    if (!$('country-filter')) {
      const wrap = document.createElement('label');
      wrap.className = 'country-control';
      wrap.style.cssText = 'display:block;margin:0 0 12px;max-width:260px';
      wrap.innerHTML = 'Filter by country<select id="country-filter" class="outline" style="display:block;width:100%;margin-top:6px"><option>All countries</option><option>Zimbabwe</option><option>South Africa</option><option>Botswana</option><option>Zambia</option><option>Other</option></select>';
      filePanel.insertBefore(wrap, $('file-list'));
      $('country-filter').addEventListener('change', () => {
        selectedCountry = $('country-filter').value;
        loadApprovedFiles();
      });
    }
    if (!$('upload-country')) {
      const label = document.createElement('label');
      label.innerHTML = 'Country<select id="upload-country" required><option value="Zimbabwe">Zimbabwe</option><option value="Zambia">Zambia</option><option value="South Africa">South Africa</option><option value="Botswana">Botswana</option><option value="Malawi">Malawi</option><option value="Mozambique">Mozambique</option><option value="Other">Other</option></select>';
      $('upload-form').insertBefore(label, $('upload-form').querySelector('button[type="submit"]'));
    }
    if (!$('upload-app')) { const l=document.createElement('label'); l.textContent='VPN application'; const s=document.createElement('select'); s.id='upload-app'; s.innerHTML='<option>HA Tunnel</option><option>HTTP Custom</option><option>V2Box</option><option>Stark VPN</option><option>NPV Tunnel</option><option>HTTP Injector</option><option>OpenVPN</option><option>Other</option>'; l.append(s); $('upload-form').insertBefore(l,$('upload-form').querySelector('button[type="submit"]')); }
    if (!$('upload-network')) { const l=document.createElement('label'); l.textContent='Network / operator'; const s=document.createElement('select'); s.id='upload-network'; s.innerHTML='<option>Econet</option><option>NetOne</option><option>Telecel</option><option>Airtel</option><option>MTN</option><option>Other</option>'; l.append(s); $('upload-form').insertBefore(l,$('upload-form').querySelector('button[type="submit"]')); }
    if (!$('upload-expiry-days')) { const l=document.createElement('label'); l.textContent='File expiry'; const s=document.createElement('select'); s.id='upload-expiry-days'; s.innerHTML='<option value="7">7 days</option><option value="14">14 days</option><option value="30">30 days</option><option value="0">No expiry date</option>'; l.append(s); $('upload-form').insertBefore(l,$('upload-form').querySelector('button[type="submit"]')); }
  }
  ensureCountryControls();

  async function recordAutomaticView(file, viewLabel) {
    if (!file?.id || viewedThisPage.has(file.id)) return;
    viewedThisPage.add(file.id);
    const { error } = await db.rpc('record_file_view', { file_id: file.id });
    if (error) {
      viewedThisPage.delete(file.id);
      console.warn('Automatic file view was not recorded:', error.message);
      return;
    }
    if (viewLabel) {
      const updatedCount = Number(file.view_count || 0) + 1;
      viewLabel.textContent = `${file.file_name || 'File'} · ${file.uploader || 'Community member'} · ${file.country || 'Zimbabwe'} · ${updatedCount} views`;
    }
  }

  async function loadApprovedFiles() {
    const box = $('file-list');
    box.innerHTML = '<p class="muted">Loading approved files…</p>';
    let result = await db.from('vpn_submissions')
      .select('id,title,uploader,file_name,file_size,storage_path,country,vpn_app,network,view_count,download_count,created_at')
      .eq('status', 'approved').order('created_at', { ascending: false });
    // Older NARU versions used file_path instead of storage_path.
    if (result.error && /storage_path/i.test(result.error.message)) {
      result = await db.from('vpn_submissions')
        .select('id,title,uploader,file_name,file_size,file_path,country,vpn_app,network,view_count,download_count,created_at')
        .eq('status', 'approved').order('created_at', { ascending: false });
    }
    // Graceful fallback when the optional country/app/network columns are not installed.
    if (result.error && /country|vpn_app|network/i.test(result.error.message)) {
      result = await db.from('vpn_submissions')
        .select('id,title,uploader,file_name,file_size,storage_path,file_path,view_count,download_count,created_at')
        .eq('status', 'approved').order('created_at', { ascending: false });
      if (selectedCountry !== 'All countries') {
        box.innerHTML = '<p class="muted">Run the supplied Supabase update to enable country filtering.</p>';
        return;
      }
    }
    if (result.error) {
      box.textContent = 'Could not load files: ' + result.error.message;
      return;
    }
    allApprovedFiles = result.data || [];
    const views = allApprovedFiles.reduce((sum, file) => sum + Number(file.view_count || 0), 0);
    const downloads = allApprovedFiles.reduce((sum, file) => sum + Number(file.download_count || 0), 0);
    if ($('total-views')) $('total-views').textContent = views.toLocaleString();
    if ($('total-downloads')) $('total-downloads').textContent = downloads.toLocaleString();
    renderFilteredFiles();
    renderSavedFiles();
    if (location.hash === '#downloads') document.dispatchEvent(new CustomEvent('naru:downloads-open'));
  }

  function renderFilteredFiles() {
    const box = $('file-list');
    const files = allApprovedFiles.filter(file => {
      const q = configSearch.toLowerCase();
      const matchesSearch = !q || [file.title,file.file_name,file.uploader,file.country,file.vpn_app,file.network].some(v => String(v || '').toLowerCase().includes(q));
      const matchesApp = selectedApp === 'All applications' || (file.vpn_app || 'Other') === selectedApp;
      const matchesNetwork = selectedNetwork === 'All networks' || (file.network || 'Other') === selectedNetwork;
      return matchesSearch && matchesApp && matchesNetwork;
    });
    box.innerHTML = '';
    if (!files.length) {
      box.innerHTML = '<p class="muted">No approved files found for this country.</p>';
      return;
    }
    const flagFor = country => ({Zimbabwe:'🇿🇼','South Africa':'🇿🇦',Zambia:'🇿🇲',Botswana:'🇧🇼',Malawi:'🇲🇼',Mozambique:'🇲🇿',Kenya:'🇰🇪',Nigeria:'🇳🇬',Ghana:'🇬🇭',India:'🇮🇳',Singapore:'🇸🇬',Germany:'🇩🇪',France:'🇫🇷',Canada:'🇨🇦','United States':'🇺🇸','United Kingdom':'🇬🇧'})[country] || '🌐';
    for (const file of files) {
      const row = document.createElement('article'); row.className = 'config-card';
      const info = document.createElement('div'); info.className = 'config-card-info';
      const title = document.createElement('b'); title.className = 'config-card-title';
      title.textContent = `${flagFor(file.country || 'Zimbabwe')}  ${file.title || file.file_name || 'VPN file'}`;
      const detail = document.createElement('small'); detail.className = 'config-detail';
      detail.textContent = `@${file.uploader || 'Community member'}  ·  ${(file.network || 'Other').toUpperCase()}`;
      const chips = document.createElement('div'); chips.className = 'config-meta';
      for (const value of [file.vpn_app || 'Other app', (file.country || 'Zimbabwe').toUpperCase()]) {
        const chip=document.createElement('span'); chip.className='config-chip'; chip.textContent=value; chips.append(chip);
      }
      const stats = document.createElement('div'); stats.className = 'config-card-stats';
      const downloads = document.createElement('span'); downloads.textContent = `⇩ ${Number(file.download_count || 0)}`;
      const views = document.createElement('span'); views.textContent = `◉ ${Number(file.view_count || 0)}`;
      stats.append(downloads, views); info.append(title, detail, chips, stats);
      const actions = document.createElement('div'); actions.className = 'file-actions';
      const save = document.createElement('button'); save.type='button'; save.className='outline save-config';
      save.textContent=savedIds.has(String(file.id))?'▣':'♧'; save.setAttribute('aria-label','Save configuration');
      save.addEventListener('click',()=>{const id=String(file.id);if(savedIds.has(id))savedIds.delete(id);else savedIds.add(id);saveBookmarks();save.textContent=savedIds.has(id)?'▣':'♧';renderSavedFiles();});
      const get = document.createElement('button'); get.type='button'; get.className='primary'; get.textContent='Get';
      get.addEventListener('click',()=>openConfigDetails(file)); actions.append(save,get);
      row.append(info,actions); box.append(row); void recordAutomaticView(file, detail);
    }
  }

  function openConfigDetails(file) {
    selectedDetailFile = file;
    const modal = $('configModal');
    if (!modal) return;
    $('configModalTitle').textContent = file.title || file.file_name || 'VPN configuration';
    $('configModalDescription').textContent = `${file.file_name || 'Configuration file'} · Shared by ${file.uploader || 'Community member'}. Only download files you trust.`;
    const meta = $('configModalMeta');
    meta.innerHTML = '';
    for (const value of [file.country || 'Zimbabwe', file.vpn_app || 'Other app', file.network || 'Other network', `${Number(file.view_count || 0)} views`]) {
      const chip = document.createElement('span'); chip.textContent = value; meta.append(chip);
    }
    modal.classList.add('show');
  }
  $('closeConfigModal')?.addEventListener('click', () => $('configModal')?.classList.remove('show'));
  $('configModal')?.addEventListener('click', event => { if (event.target === $('configModal')) $('configModal').classList.remove('show'); });
  $('configModalDownload')?.addEventListener('click', async () => {
    if (selectedDetailFile) await downloadFile(selectedDetailFile);
  });

  async function downloadFile(file) {
    if (!currentUser) {
      alert('Please sign in before downloading files.');
      if (location.hash !== '#signin') location.hash = '#signin';
      return;
    }
    const path = file.storage_path || file.file_path;
    if (!path) return alert('This file has no storage path. Please contact the administrator.');
    const { data, error } = await db.storage.from(FILE_BUCKET).createSignedUrl(path, 90);
    if (error) return alert('Download failed: ' + error.message);
    await db.rpc('record_file_download', { file_id: file.id });
    downloadedIds.add(String(file.id)); localStorage.setItem('naru-vpn-downloads', JSON.stringify([...downloadedIds]));
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  }

  function renderSavedFiles() {
    const box = $('saved-list'); if (!box) return;
    const saved = allApprovedFiles.filter(file => (activeSavedTab === 'downloads' ? downloadedIds : savedIds).has(String(file.id)));
    if (activeSavedTab === 'downloads' && !saved.length) { box.innerHTML = '<p class="muted">No download history in this browser yet.</p>'; return; }
    box.innerHTML = '';
    if (!saved.length) { box.innerHTML = '<p class="muted">No saved configurations yet. Tap ☆ Save on a config card to bookmark it.</p>'; return; }
    for (const file of saved) {
      const row=document.createElement('div'); row.className='config-card';
      const info=document.createElement('div'); const title=document.createElement('b'); title.textContent=file.title||file.file_name||'VPN config';
      const detail=document.createElement('small'); detail.className='config-detail'; detail.textContent=`${file.country||'Zimbabwe'} · ${file.vpn_app||'Other'} · ${file.uploader||'Community member'}`;
      info.append(title,detail); const actions=document.createElement('div'); actions.className='file-actions';
      const get=document.createElement('button'); get.className='primary'; get.type='button'; get.textContent='Get'; get.addEventListener('click',()=>downloadFile(file));
      const remove=document.createElement('button'); remove.className='outline'; remove.type='button'; remove.textContent='Remove'; remove.addEventListener('click',()=>{savedIds.delete(String(file.id));saveBookmarks();renderSavedFiles();renderFilteredFiles();});
      actions.append(get,remove);row.append(info,actions);box.append(row);
    }
  }
  document.addEventListener('naru:saved-open', renderSavedFiles);
  $('saved-refresh')?.addEventListener('click', renderSavedFiles);
  document.querySelectorAll('[data-saved-tab]').forEach(button=>button.addEventListener('click',()=>{activeSavedTab=button.dataset.savedTab;document.querySelectorAll('[data-saved-tab]').forEach(b=>b.classList.toggle('active',b===button));renderSavedFiles();}));

  async function loadNotifications() {
    const box = $('notification-list');
    if (!box) return;
    if (!currentUser) { box.innerHTML = ''; status('notifications-gate','Sign in to view notifications.'); return; }
    status('notifications-gate','Your latest account and file updates.');
    const { data, error } = await db.from('notifications').select('id,title,body,kind,is_read,created_at').eq('user_id',currentUser.id).order('created_at',{ascending:false}).limit(40);
    if (error) { box.textContent = 'Notifications are not ready. Run the supplied database update. ' + error.message; return; }
    box.innerHTML='';
    const unreadCount=(data||[]).filter(n=>!n.is_read).length;
    const badge=$('inbox-badge'); if(badge){badge.textContent=unreadCount;badge.classList.toggle('hidden',unreadCount===0);}
    if (!data?.length) { box.innerHTML='<p class="muted">You have no notifications yet.</p>'; return; }
    for (const item of data) {
      const kind=String(item.kind||'system').toLowerCase();
      if(activeInboxFilter!=='all' && !kind.includes(activeInboxFilter)) continue;
      const row=document.createElement('div'); row.className='notification-item'+(item.is_read?'':' unread');
      const title=document.createElement('b'); title.textContent=item.title;
      const body=document.createElement('p'); body.textContent=item.body || '';
      const time=document.createElement('small'); time.textContent=new Date(item.created_at).toLocaleString();
      row.append(title,body,time); box.append(row);
      if (!item.is_read) void db.from('notifications').update({is_read:true}).eq('id',item.id).eq('user_id',currentUser.id);
    }
  }

  async function loadCommunity() {
    const box = $('community-messages');
    if (!currentUser) {
      box.innerHTML = '<p class="muted">Please sign in to view and send community messages.</p>';
      status('community-status', 'Sign in to use the community.');
      return;
    }
    const { data, error } = await db.from('community_posts')
      .select('id,user_id,message,created_at')
      .order('created_at', { ascending: false }).limit(100);
    if (error) {
      box.textContent = 'Could not load community messages: ' + error.message;
      return;
    }
    box.innerHTML = '';
    if (!data?.length) {
      box.innerHTML = '<p class="muted">No community messages yet. Start the conversation.</p>';
      return;
    }
    for (const post of data) {
      const row = document.createElement('div');
      row.className = 'config-card';
      const content = document.createElement('div');
      const message = document.createElement('b');
      message.style.whiteSpace = 'pre-wrap';
      message.textContent = post.message;
      const when = document.createElement('small');
      when.textContent = new Date(post.created_at).toLocaleString();
      content.append(message, when);
      row.append(content);
      box.append(row);
    }
  }

  $('community-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!currentUser) return status('community-status', 'Please sign in first.');
    const input = $('community-message');
    const message = input.value.trim();
    if (!message) return;
    status('community-status', 'Sending…');
    const { error } = await db.from('community_posts').insert({ user_id: currentUser.id, message });
    if (error) return status('community-status', error.message);
    input.value = '';
    status('community-status', 'Message sent.');
    await loadCommunity();
  });

  async function loadProfile() {
    if (!currentUser) {
      status('profile-status', 'Sign in to edit your profile.');
      return;
    }
    const { data, error } = await db.from('profiles').select('display_name,about,avatar_url').eq('id', currentUser.id).maybeSingle();
    if (error) return status('profile-status', error.message);
    if (data) {
      $('profile-name').value = data.display_name || '';
      $('profile-about').value = data.about || '';
      $('profile-preview-name').textContent = data.display_name || currentUser.email || 'Member';
      if (data.avatar_url) { $('profile-preview').src=data.avatar_url; $('profile-preview').classList.remove('hidden'); }
    }
  }

  $('profile-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!currentUser) return status('profile-status', 'Please sign in first.');
    status('profile-status', 'Saving profile…');
    let avatar_url;
    const avatar = $('profile-avatar').files?.[0];
    if (avatar) {
      if (!avatar.type.startsWith('image/')) return status('profile-status', 'Choose an image file.');
      const path = `${currentUser.id}/${crypto.randomUUID()}-${avatar.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const uploaded = await db.storage.from(AVATAR_BUCKET).upload(path, avatar, { upsert: true });
      if (uploaded.error) return status('profile-status', uploaded.error.message);
      const publicResult = db.storage.from(AVATAR_BUCKET).getPublicUrl(path);
      avatar_url = publicResult.data.publicUrl;
    }
    const profile = {
      id: currentUser.id,
      display_name: $('profile-name').value.trim() || 'Community member',
      about: $('profile-about').value.trim(),
      updated_at: new Date().toISOString()
    };
    if (avatar_url) profile.avatar_url = avatar_url;
    const { error } = await db.from('profiles').upsert(profile, { onConflict: 'id' });
    status('profile-status', error ? error.message : 'Profile saved.');
    if (!error && avatar_url) { $('profile-preview').src=avatar_url; $('profile-preview').classList.remove('hidden'); }
  });

  // Uploads must be stored under the signed-in user's folder and include user_id,
  // because the supplied Supabase RLS policies enforce both conditions.
  $('upload-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!currentUser) return status('upload-status', 'Please sign in before submitting a file.');
    const file = $('file').files?.[0];
    if (!file) return status('upload-status', 'Choose a file first.');
    if (file.size > 50 * 1024 * 1024) return status('upload-status', 'Maximum file size is 50 MB.');
    const title = $('title').value.trim();
    if (!title) return status('upload-status', 'Enter a file title.');
    status('upload-status', 'Uploading…');
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const path = `${currentUser.id}/${crypto.randomUUID()}-${safeName}`;
    const uploaded = await db.storage.from(FILE_BUCKET).upload(path, file, { upsert: false });
    if (uploaded.error) return status('upload-status', uploaded.error.message);
    const record = {
      title,
      uploader: $('uploader').value.trim() || 'Community member',
      file_name: file.name,
      file_size: file.size,
      storage_path: path,
      user_id: currentUser.id,
      status: 'pending',
      country: $('upload-country')?.value || 'Zimbabwe',
      vpn_app: $('upload-app')?.value || 'Other',
      network: $('upload-network')?.value || 'Other',
      expires_at: Number($('upload-expiry-days')?.value || 0) > 0 ? new Date(Date.now() + Number($('upload-expiry-days').value) * 86400000).toISOString() : null
    };
    const saved = await db.from('vpn_submissions').insert(record);
    if (saved.error) {
      await db.storage.from(FILE_BUCKET).remove([path]);
      return status('upload-status', saved.error.message);
    }
    $('upload-form').reset();
    status('upload-status', 'File submitted. It will appear after administrator approval.');
  });

  async function loadPending() {
    if (!isAdmin) return;
    const box = $('pending-list');
    const { data, error } = await db.from('vpn_submissions').select('*')
      .eq('status', 'pending').order('created_at', { ascending: true });
    if (error) { box.textContent = error.message; return; }
    box.innerHTML = '<h3>Pending submissions</h3>';
    if (!data?.length) { box.innerHTML += '<p class="muted">Nothing waiting for review.</p>'; return; }
    for (const file of data) {
      const row = document.createElement('div'); row.className = 'file-row';
      const info = document.createElement('div');
      const name = document.createElement('b'); name.textContent = file.title || file.file_name;
      const detail = document.createElement('small'); detail.textContent = `${file.file_name} · ${file.country || 'Zimbabwe'} · ${file.uploader || 'Member'}`;
      info.append(name, detail);
      const actions = document.createElement('div'); actions.className = 'file-actions';
      for (const [label, nextStatus] of [['Approve', 'approved'], ['Reject', 'rejected']]) {
        const button = document.createElement('button'); button.type = 'button'; button.className = 'outline'; button.textContent = label;
        button.addEventListener('click', async () => {
          const { error: updateError } = await db.from('vpn_submissions').update({ status: nextStatus }).eq('id', file.id);
          if (updateError) alert(updateError.message);
          else { await loadPending(); await loadApprovedFiles(); }
        });
        actions.append(button);
      }
      row.append(info, actions); box.append(row);
    }
  }

  async function loadAdminFiles() {
    if (!isAdmin) return;
    const box = $('pending-list');
    const { data, error } = await db.from('vpn_submissions').select('*')
      .eq('status', 'approved').order('created_at', { ascending: false });
    if (error) return;
    const heading = document.createElement('h3'); heading.textContent = 'Approved files · Admin delete'; box.append(heading);
    for (const file of (data || [])) {
      const row = document.createElement('div'); row.className = 'file-row';
      const info = document.createElement('div');
      const name = document.createElement('b'); name.textContent = file.title || file.file_name;
      const small = document.createElement('small'); small.textContent = file.file_name || '';
      info.append(name, small);
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'outline'; remove.textContent = 'Delete';
      remove.addEventListener('click', async () => {
        if (!confirm(`Delete “${file.title || file.file_name}”? This cannot be undone.`)) return;
        const path = file.storage_path || file.file_path;
        if (path) {
          const storageDelete = await db.storage.from(FILE_BUCKET).remove([path]);
          if (storageDelete.error) return alert('Could not delete stored file: ' + storageDelete.error.message);
        }
        const { error: rowError } = await db.from('vpn_submissions').delete().eq('id', file.id);
        if (rowError) return alert('Could not delete file record: ' + rowError.message);
        await loadAdminPanel();
        await loadApprovedFiles();
      });
      row.append(info, remove); box.append(row);
    }
  }

  async function loadAdminPanel() {
    $('pending-list').innerHTML = '';
    await loadPending();
    await loadAdminFiles();
  }

  $('login-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    status('admin-status', 'Signing in…');
    const { error } = await db.auth.signInWithPassword({
      email: $('admin-email').value.trim(),
      password: $('admin-password').value
    });
    if (error) status('admin-status', error.message);
  });

  $('logout')?.addEventListener('click', async () => {
    const { error } = await db.auth.signOut();
    if (error) status('admin-status', error.message);
  });

  $('refresh')?.addEventListener('click', loadApprovedFiles);
  $('library-refresh')?.addEventListener('click', loadApprovedFiles);
  $('user-logout')?.addEventListener('click', async () => { await db.auth.signOut(); });
  $('settings-signout')?.addEventListener('click', async () => { await db.auth.signOut(); location.hash='#files'; });
  $('notifications-refresh')?.addEventListener('click', loadNotifications);
  $('config-search')?.addEventListener('input', e => { configSearch=e.target.value.trim(); renderFilteredFiles(); });
  $('search-page-form')?.addEventListener('submit', e => { e.preventDefault(); configSearch=$('config-search').value.trim(); renderFilteredFiles(); location.hash='#files'; });
  document.querySelectorAll('.category-pill[data-app]').forEach(button => button.addEventListener('click', () => {
    selectedApp = button.dataset.app;
    $('app-filter').value = selectedApp;
    document.querySelectorAll('.category-pill').forEach(pill => pill.classList.toggle('active', pill === button));
    renderFilteredFiles();
  }));
  $('change-country')?.addEventListener('click', () => { location.hash='#countries'; });
  $('country-filter')?.addEventListener('change', e => {
    selectedCountry=e.target.value;
    const label=$('popular-country-label');
    if(label) label.textContent=`Popular configurations in ${selectedCountry === 'All countries' ? 'all countries' : selectedCountry}`;
    loadApprovedFiles();
  });
  $('app-filter')?.addEventListener('change', e => { selectedApp=e.target.value; renderFilteredFiles(); });
  $('network-filter')?.addEventListener('change', e => { selectedNetwork=e.target.value; renderFilteredFiles(); });

  document.querySelectorAll('[data-inbox-filter]').forEach(button=>button.addEventListener('click',()=>{
    activeInboxFilter=button.dataset.inboxFilter;document.querySelectorAll('[data-inbox-filter]').forEach(b=>b.classList.toggle('active',b===button));loadNotifications();
  }));

  async function loadPrivateMonitoring() {
    const box=$('monitoring-list'); if(!box) return;
    if(!currentUser){ status('monitoring-gate','Sign in to view your private monitoring records.'); box.innerHTML=''; return; }
    status('monitoring-gate',isAdmin?'Administrator view: all authorised file monitoring records.':'Showing monitoring records for files you own.');
    const {data,error}=await db.from('vpn_file_monitoring').select('file_id,owner_id,file_title,file_name,active_connections,total_connections,bytes_up,bytes_down,expires_at,last_seen_at,updated_at').order('updated_at',{ascending:false}).limit(200);
    if(error){box.textContent='Monitoring database is not ready. Run the supplied SQL update. '+error.message;return;}
    if(!data?.length){box.innerHTML='<p class="muted">No monitored files yet. Upload a file and select its expiry period.</p>';return;}
    box.innerHTML='';
    const fmt=n=>{n=Number(n||0);return n>=1073741824?(n/1073741824).toFixed(2)+' GB':n>=1048576?(n/1048576).toFixed(1)+' MB':(n/1024).toFixed(1)+' KB';};
    for(const item of data){
      const card=document.createElement('article');card.className='config-card';
      const info=document.createElement('div');
      const title=document.createElement('b');title.textContent=item.file_title||item.file_name||('File '+String(item.file_id).slice(0,8));
      const details=document.createElement('small');details.className='config-detail';
      const used=Number(item.bytes_up||0)+Number(item.bytes_down||0);
      const expiry=item.expires_at?Math.max(0,Math.ceil((new Date(item.expires_at)-Date.now())/86400000))+' days left': 'No expiry set';
      details.textContent=`Active connections: ${Number(item.active_connections||0)} · Total sessions: ${Number(item.total_connections||0)} · Total used: ${fmt(used)} (up ${fmt(item.bytes_up)}, down ${fmt(item.bytes_down)}) · Expiry: ${expiry} · Last activity: ${item.last_seen_at?new Date(item.last_seen_at).toLocaleString():'Not reported'}`;
      info.append(title,details);card.append(info);box.append(card);
    }
  }
  document.addEventListener('naru:monitoring-open',()=>{void loadPrivateMonitoring();});
  document.addEventListener('naru:downloads-open',()=>{
    const box=$('downloads-list');if(!box)return;const rows=allApprovedFiles.filter(f=>downloadedIds.has(String(f.id)));
    box.innerHTML='';if(!rows.length){box.innerHTML='<p class="muted">No local download history found on this device.</p>';return;}
    rows.forEach(f=>{const row=document.createElement('article');row.className='config-card';const info=document.createElement('div');const b=document.createElement('b');b.textContent=f.title||f.file_name;const d=document.createElement('small');d.className='config-detail';d.textContent=f.country||'Configuration';info.append(b,d);row.append(info);box.append(row);});
  });

  async function applySession(session) {
    currentUser = session?.user || null;
    isAdmin = currentUser?.app_metadata?.role === 'admin';
    const authState = $('header-auth-state');
    const signInButton = $('openSignin');
    if (authState) authState.textContent = currentUser ? 'SIGNED IN' : 'USER';
    if (signInButton) signInButton.textContent = currentUser ? 'Account' : 'Sign in';
    const logout = $('logout');
    if (logout) logout.classList.toggle('hidden', !isAdmin);
    if ($('login-form')) $('login-form').classList.toggle('hidden', isAdmin);
    if (isAdmin) {
      status('admin-status', `Administrator signed in: ${currentUser.email || ''}`);
      $('admin')?.classList.remove('hidden');
      $('admin-gate')?.classList.add('hidden');
      await loadAdminPanel();
    } else {
      $('admin')?.classList.add('hidden');
      $('admin-gate')?.classList.remove('hidden');
      if ($('login-form')) $('login-form').classList.remove('hidden');
      if ($('pending-list')) $('pending-list').innerHTML = '';
      status('admin-status', currentUser ? 'Signed in as a member. Administrator access is restricted.' : '');
    }
    if (currentUser) {
      status('community-status', 'You are signed in.');
      await loadCommunity();
      await loadProfile();
      await loadNotifications();
      if (location.hash === '#monitoring') await loadPrivateMonitoring();
      $('upload-form')?.classList.remove('hidden'); $('upload-gate')?.classList.add('hidden');
      $('community-form')?.classList.remove('hidden'); $('community-messages')?.classList.remove('hidden'); $('community-gate')?.classList.add('hidden');
      $('profile-form')?.classList.remove('hidden'); $('profile-gate')?.classList.add('hidden'); $('profile-preview-wrap')?.classList.remove('hidden'); $('user-logout')?.classList.remove('hidden');
    } else {
      await loadCommunity();
      await loadNotifications();
      if (location.hash === '#monitoring') await loadPrivateMonitoring();
      $('upload-form')?.classList.add('hidden'); $('upload-gate')?.classList.remove('hidden');
      $('community-form')?.classList.add('hidden'); $('community-messages')?.classList.add('hidden'); $('community-gate')?.classList.remove('hidden');
      $('profile-form')?.classList.add('hidden'); $('profile-gate')?.classList.remove('hidden'); $('profile-preview-wrap')?.classList.add('hidden'); $('user-logout')?.classList.add('hidden');
      status('profile-status', 'Sign in to edit your profile.');
    }
  }

  // The account sign-in/sign-up forms are already wired in index.html.
  // Listen for the shared Supabase session so Community/Profile update immediately.
  db.auth.onAuthStateChange((_event, session) => {
    setTimeout(() => { void applySession(session); }, 0);
  });

  $('year').textContent = new Date().getFullYear();
  void loadApprovedFiles();
  db.auth.getSession().then(({ data, error }) => {
    if (error) console.error('Could not restore sign-in session:', error.message);
    void applySession(data?.session || null);
  });

  // Realtime refresh when community messages are added. The UI remains usable without Realtime.
  try {
    db.channel('naru-hub-community-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'community_posts' }, () => {
        if (currentUser) void loadCommunity();
      }).subscribe();
  } catch (error) {
    console.warn('Community live refresh is unavailable:', error);
  }
})();
