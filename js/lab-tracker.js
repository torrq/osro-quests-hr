(function() {
  const TRACKER_STORAGE_KEY = (typeof LOCAL_STORAGE !== 'undefined' && LOCAL_STORAGE.lab_tracker) || 'osrohr_lab_tracker_v1';
  
  let trackerState = {
    deposits: {},
    unlocks: {}
  };
  
  let currentSearchQuery = "";
  let currentSearchDesc = false;
  let currentFilter = "all"; // 'all' | 'need' | 'want' | 'have'
  let currentClassFilter = "all"; // 'all' | 'card' | 'equip/costume'
  let currentSourceFilter = "all";
  let currentLocationFilter = "all";
  
  let sortState = {
    key: "default", // 'default', 'have', 'want', 'name', 'effect', 'class'
    dir: "asc"      // 'asc', 'desc'
  };
  
  let lastTab = "";
  function checkTabChange(currentTabName) {
    if (lastTab !== currentTabName) {
      lastTab = currentTabName;
      currentSearchQuery = "";
      currentSearchDesc = false;
      currentFilter = "all";
      currentClassFilter = "all";
      currentSourceFilter = "all";
      currentLocationFilter = "all";
      sortState = { key: "default", dir: "asc" };
    }
  }
  
  function loadTrackerState() {
    try {
      const stored = window.osroStore ? osroStore.getJson(TRACKER_STORAGE_KEY) : JSON.parse(localStorage.getItem(TRACKER_STORAGE_KEY));
      if (stored) {
        trackerState = stored;
      }
    } catch (e) {
      console.error("Failed to load tracker state", e);
    }
    if (!trackerState.deposits) trackerState.deposits = {};
    if (!trackerState.unlocks) trackerState.unlocks = {};
  }
  
  function saveTrackerState() {
    try {
      if (window.osroStore) {
        osroStore.setItem(TRACKER_STORAGE_KEY, trackerState);
      } else {
        localStorage.setItem(TRACKER_STORAGE_KEY, JSON.stringify(trackerState));
      }
    } catch (e) {
      console.error("Failed to save tracker state", e);
    }
  }

  function getItemCategory(itemId, itemClass, itemName) {
    const lowerName = (itemName || "").toLowerCase();
    const lowerClass = (itemClass || "").toLowerCase();
    
    if (lowerName.includes("card") || lowerClass.includes("card")) {
      return "Card";
    }
    
    return "Equip/Costume";
  }

  const SOURCE_GROUPS_ORDER = [
    "Halloween Event",
    "Donate",
    "Christmas Event",
    "Quest",
    "Valentine Event",
    "Quest/Donate",
    "Gacha Machine",
    "Headgear Points"
  ];

  const LOCATION_GROUPS_ORDER = [
    "Upper",
    "Mid",
    "Lower",
    "Garment",
    "Costume Weapon"
  ];

  function getItemSource(desc) {
    if (!desc) return "";
    const rawDesc = Array.isArray(desc) ? desc.join("\n") : String(desc);
    const cleanDesc = rawDesc.replace(/\^[0-9A-Fa-f]{6}/g, "");
    const m = cleanDesc.match(/Source\s*:\s*([^\r\n]+)/i);
    if (!m) return "";
    const raw = m[1].trim();
    const lower = raw.toLowerCase();
    if (lower === "halloween event") return "Halloween Event";
    const xmas = lower.match(/^(?:christmas\s+(\d{4})|(\d{4})\s+christmas)$/);
    if (lower === "christmas event" || (xmas && Number(xmas[1] || xmas[2]) >= 2024)) return "Christmas Event";
    if (lower === "valentine event") return "Valentine Event";
    if (lower === "donation exclusive" || lower === "donate shop" || lower === "donate exclusive" || lower === "donate") return "Donate";
    if (lower === "quest shop" || lower === "quest item" || lower === "quest") return "Quest";
    if (lower === "quest/donate") return "Quest/Donate";
    if (lower === "gacha machine") return "Gacha Machine";
    if (lower === "headgear points") return "Headgear Points";
    return raw;
  }

  function getItemLocation(itemId, itemClass, itemName, desc) {
    if (getItemCategory(itemId, itemClass, itemName) === "Card") return "";
    if (!desc) return "";
    const rawDesc = Array.isArray(desc) ? desc.join("\n") : String(desc);
    const cleanDesc = rawDesc.replace(/\^[0-9A-Fa-f]{6}/g, "");
    const m = cleanDesc.match(/(?:Equipped\s+On|Location)\s*:\s*([^\r\n]+)/i);
    if (!m) return "";
    const raw = m[1].trim();
    const lower = raw.toLowerCase();
    if (lower === "upper") return "Upper";
    if (lower === "mid" || lower === "middle") return "Mid";
    if (lower === "lower") return "Lower";
    if (lower === "garment") return "Garment";
    if (lower === "shadow weapon") return "Costume Weapon";
    return raw;
  }

  // Aggregate stats from checked items in both lists
  function getAggregatedStats() {
    const totalStats = {};
    const totalUnparsed = [];

    const processList = (listName, subState) => {
      const listData = DATA.itemLists?.find(l => l.name === listName);
      if (!listData || !listData.items) return;
      
      listData.items.forEach(id => {
        if (subState[id]?.have) {
          const effectText = listData.effects?.[id];
          if (effectText) {
            const { stats, unparsed } = parseEffect(effectText);
            for (const [stat, val] of Object.entries(stats)) {
              if (!totalStats[stat]) {
                totalStats[stat] = { value: 0, sources: [] };
              }
              totalStats[stat].value += val;
              const itemInfo = DATA.items[id];
              totalStats[stat].sources.push({
                itemId: id,
                itemName: itemInfo ? itemInfo.name : `Item #${id}`,
                listName: listName,
                value: val
              });
            }
            unparsed.forEach(u => {
              const itemInfo = DATA.items[id];
              totalUnparsed.push({
                effectText: u,
                itemId: id,
                itemName: itemInfo ? itemInfo.name : `Item #${id}`,
                listName: listName
              });
            });
          }
        }
      });
    };

    processList("Deposit List", trackerState.deposits);
    processList("Unlock List", trackerState.unlocks);

    return { parsed: totalStats, unparsed: totalUnparsed };
  }

  function getListCounts(listName, subState) {
    const listData = DATA.itemLists?.find(l => l.name === listName);
    if (!listData || !listData.items) return { have: 0, want: 0, total: 0 };
    
    let have = 0;
    let want = 0;
    listData.items.forEach(id => {
      if (subState[id]?.have) have++;
      if (subState[id]?.want) want++;
    });
    
    return { have, want, total: listData.items.length };
  }

  // ===== RENDER DASHBOARD =====
  function trackerRenderDashboard() {
    checkTabChange("dashboard");
    loadTrackerState();
    const mainContainer = document.getElementById('mainContent');
    if (!mainContainer) return;
    
    const depCounts = getListCounts("Deposit List", trackerState.deposits);
    const unlCounts = getListCounts("Unlock List", trackerState.unlocks);
    
    const depPct = depCounts.total ? Math.round((depCounts.have / depCounts.total) * 100) : 0;
    const unlPct = unlCounts.total ? Math.round((unlCounts.have / unlCounts.total) * 100) : 0;
    
    const { parsed, unparsed } = getAggregatedStats();
    
    let statsHtml = "";
    if (Object.keys(parsed).length === 0 && unparsed.length === 0) {
      statsHtml = `<div class="empty-msg-centered" style="padding: 10px;">Check items as 'Have' in the lists to see aggregated stat bonuses here.</div>`;
    } else {
      statsHtml += `<div class="dt-stats-grid">`;
      const sortedKeys = Object.keys(parsed).sort();
      sortedKeys.forEach(stat => {
        const isPercent = stat.endsWith('%');
        const displayName = isPercent ? stat.replace(/%$/, '').trim() : stat;
        const suffix = isPercent ? '%' : '';
        const data = parsed[stat];
        const sign = data.value >= 0 ? '+' : '';
        
        // Sort sources by list name (Deposit first), then alphabetically by item name
        const sortedSources = [...data.sources].sort((a, b) => {
          if (a.listName !== b.listName) {
            return a.listName === 'Deposit List' ? -1 : 1;
          }
          return a.itemName.localeCompare(b.itemName);
        });
        
        statsHtml += `
          <div class="dt-stat-item" onclick="window.toggleTrackerStatDetail(this)">
            <div class="dt-stat-summary">
              <div class="dt-stat-summary-info">
                <span class="dt-stat-name">${displayName}</span>
                <span class="dt-stat-val">${sign}${data.value}${suffix}</span>
              </div>
              <span class="dt-stat-summary-arrow">▶</span>
            </div>
            <div class="dt-stat-details" style="display: none;">
              ${sortedSources.map(src => `
                <div class="dt-unparsed-card" style="margin-top: 4px; padding: 6px 10px; cursor: default;" onclick="event.stopPropagation()">
                  <div class="dt-unparsed-header" style="font-size: 11px;">
                    <span class="dt-unparsed-text" style="font-size: 11px; font-weight: normal; color: var(--accent);">${displayName}: ${src.value >= 0 ? '+' : ''}${src.value}${suffix}</span>
                    <span class="dt-unparsed-badge badge--${src.listName === 'Deposit List' ? 'deposit' : 'unlock'}" style="font-size: 8px; padding: 1px 4px;">
                      ${src.listName === 'Deposit List' ? 'Deposit' : 'Unlock'}
                    </span>
                  </div>
                  <div class="dt-unparsed-source" style="font-size: 11px; margin-top: 3px;">
                    <span class="dt-unparsed-icon">${renderItemIcon(src.itemId)}</span>
                    <a href="${typeof itemUrl === 'function' ? itemUrl(src.itemId) : '?item=' + src.itemId}" onclick="event.preventDefault(); window.navigateToTrackerItem(${src.itemId});" class="item-link" style="font-size: 11px;">${src.itemName}</a>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        `;
      });
      statsHtml += `</div>`;
      
      if (unparsed.length > 0) {
        const sortedUnparsed = [...unparsed].sort((a, b) => {
          const listCompare = a.listName.localeCompare(b.listName);
          if (listCompare !== 0) return listCompare;
          const nameCompare = a.itemName.localeCompare(b.itemName);
          if (nameCompare !== 0) return nameCompare;
          return a.effectText.localeCompare(b.effectText);
        });
        statsHtml += `
          <div class="dt-other-effects">
            <div class="dt-unparsed-title">Special Effects</div>
            <div class="dt-unparsed-list">
              ${sortedUnparsed.map(item => `
                <div class="dt-unparsed-card">
                  <div class="dt-unparsed-header">
                    <span class="dt-unparsed-text">${item.effectText}</span>
                    <span class="dt-unparsed-badge badge--${item.listName === 'Deposit List' ? 'deposit' : 'unlock'}">
                      ${item.listName === 'Deposit List' ? 'Deposit' : 'Unlock'}
                    </span>
                  </div>
                  <div class="dt-unparsed-source">
                    <span class="dt-unparsed-icon">${renderItemIcon(item.itemId)}</span>
                    <a href="${typeof itemUrl === 'function' ? itemUrl(item.itemId) : '?item=' + item.itemId}" onclick="event.preventDefault(); window.navigateToTrackerItem(${item.itemId});" class="item-link">${item.itemName}</a>
                    <span class="item-row-id" style="margin-left: 4px;">#${item.itemId}</span>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        `;
      }
    }

    mainContainer.innerHTML = `
      <div class="lab-main">
        <div class="lab-section">
          <div class="lab-section-header">
            <span class="lab-section-title">
              <span class="lab-section-icon" data-svg-icon="tracker14"></span>
              Deposit & Unlock Tracker
            </span>
            <span class="lab-section-meta">Track your card unlocks and equipment deposits!</span>
          </div>
          
          <div class="dt-dashboard">
            <div class="dt-cards-container">
              <!-- Deposits Card -->
              <div class="dt-progress-card">
                <span class="dt-card-title">Equipment & Costume Deposits</span>
                <div class="dt-card-stats">
                  <span>Progress: <strong>${depCounts.have} / ${depCounts.total}</strong> (${depPct}%)</span>
                  <span>Want: <strong>${depCounts.want}</strong></span>
                </div>
                <div class="dt-progress-bar">
                  <div class="dt-progress-fill" style="width: ${depPct}%"></div>
                </div>
                <a href="#" class="dt-card-link" onclick="switchTab('lab-tracker-deposits'); return false;">View & Edit Deposits →</a>
              </div>
              
              <!-- Unlocks Card -->
              <div class="dt-progress-card">
                <span class="dt-card-title">Card Unlocks</span>
                <div class="dt-card-stats">
                  <span>Progress: <strong>${unlCounts.have} / ${unlCounts.total}</strong> (${unlPct}%)</span>
                  <span>Want: <strong>${unlCounts.want}</strong></span>
                </div>
                <div class="dt-progress-bar">
                  <div class="dt-progress-fill" style="width: ${unlPct}%"></div>
                </div>
                <a href="#" class="dt-card-link" onclick="switchTab('lab-tracker-unlocks'); return false;">View & Edit Unlocks →</a>
              </div>
            </div>
            
            <div class="dt-stats-summary">
              <span class="dt-card-title">Active Bonuses</span>
              ${statsHtml}
            </div>
          </div>
        </div>
      </div>
    `;
    
    if (window.applySvgIcons) window.applySvgIcons(mainContainer);
  }

  function getSortIndicator(key) {
    if (sortState.key !== key) return ' <span class="dt-sort-arrow">↕</span>';
    return sortState.dir === 'asc' ? ' <span class="dt-sort-arrow">▲</span>' : ' <span class="dt-sort-arrow">▼</span>';
  }

  function parseTrackerSearchQuery(query) {
    const q = (query || "").trim();
    if (!q) return null;

    const includePhrases = [];
    const includeWords = [];
    const excludePhrases = [];
    const excludeWords = [];

    const remaining = q.replace(/-?"([^"]+)"/g, (match, phrase) => {
      if (match.startsWith('-')) {
        excludePhrases.push(phrase.toLowerCase());
      } else {
        includePhrases.push(phrase.toLowerCase());
      }
      return '';
    });

    remaining.split(/\s+/).forEach(w => {
      if (w.length > 0) {
        if (w.startsWith('-') && w.length > 1) {
          excludeWords.push(w.substring(1).toLowerCase());
        } else if (!w.startsWith('-')) {
          includeWords.push(w.toLowerCase());
        }
      }
    });

    if (
      includePhrases.length === 0 &&
      includeWords.length === 0 &&
      excludePhrases.length === 0 &&
      excludeWords.length === 0
    ) {
      return null;
    }

    return { includePhrases, includeWords, excludePhrases, excludeWords };
  }

  function matchesTrackerSearch(item, parsedQuery, searchDesc) {
    if (!parsedQuery) return true;

    const nameLower = (item.name || "").toLowerCase();
    const idStr = String(item.id);
    const effectLower = (item.effect || "").toLowerCase();
    let descLower = "";
    if (searchDesc && item.desc) {
      const rawDesc = Array.isArray(item.desc) ? item.desc.join("\n") : String(item.desc);
      descLower = rawDesc.replace(/\^[0-9A-Fa-f]{6}/g, "").toLowerCase();
    }

    const matchesTerm = (term) =>
      nameLower.includes(term) ||
      idStr.includes(term) ||
      effectLower.includes(term) ||
      (searchDesc && descLower.includes(term));

    const { includePhrases, includeWords, excludePhrases, excludeWords } = parsedQuery;

    for (let i = 0; i < includePhrases.length; i++) {
      if (!matchesTerm(includePhrases[i])) return false;
    }

    for (let i = 0; i < includeWords.length; i++) {
      if (!matchesTerm(includeWords[i])) return false;
    }

    for (let i = 0; i < excludeWords.length; i++) {
      if (matchesTerm(excludeWords[i])) return false;
    }

    for (let i = 0; i < excludePhrases.length; i++) {
      if (matchesTerm(excludePhrases[i])) return false;
    }

    return true;
  }

  // ===== RENDER LIST VIEW =====
  function trackerRenderList(listName, subState) {
    checkTabChange(listName);
    loadTrackerState();
    const mainContainer = document.getElementById('mainContent');
    if (!mainContainer) return;
    
    // Check if the search input is currently focused
    const searchActive = document.activeElement && document.activeElement.classList.contains('dt-search-input');
    const cursorStart = searchActive ? document.activeElement.selectionStart : 0;
    const cursorEnd = searchActive ? document.activeElement.selectionEnd : 0;
    
    const listData = DATA.itemLists?.find(l => l.name === listName);
    if (!listData) {
      mainContainer.innerHTML = `<div class="empty-msg-centered">Error: ${listName} data not loaded.</div>`;
      return;
    }
    
    const isDeposit = listName === "Deposit List";
    
    // Resolve all item details
    const items = listData.items.map(id => {
      const itemInfo = DATA.items[id];
      const name = itemInfo ? itemInfo.name : `Item #${id}`;
      const desc = itemInfo ? itemInfo.desc : "";
      const cls = listData.classes?.[id] || "";
      return {
        id: id,
        name: name,
        desc: desc,
        effect: listData.effects?.[id] || "",
        class: cls,
        source: isDeposit ? getItemSource(desc) : "",
        location: isDeposit ? getItemLocation(id, cls, name, desc) : ""
      };
    });
    
    // Filter
    const parsedSearchQuery = parseTrackerSearchQuery(currentSearchQuery);
    let filtered = items.filter(item => {
      // Search
      if (!matchesTrackerSearch(item, parsedSearchQuery, currentSearchDesc)) return false;
      
      // Filter status
      const isHave = !!subState[item.id]?.have;
      const isWant = !!subState[item.id]?.want;
      
      if (currentFilter === "need") {
        if (isHave) return false;
      } else if (currentFilter === "want") {
        if (!isWant) return false;
      } else if (currentFilter === "have") {
        if (!isHave) return false;
      }
      
      // Filter category (only for Deposits)
      if (isDeposit && currentClassFilter !== "all") {
        const cat = getItemCategory(item.id, item.class, item.name).toLowerCase();
        if (cat !== currentClassFilter) return false;
      }

      // Filter Source & Location (only for Deposits)
      if (isDeposit && currentSourceFilter !== "all") {
        if (item.source !== currentSourceFilter) return false;
      }
      if (isDeposit && currentLocationFilter !== "all") {
        if (item.location !== currentLocationFilter) return false;
      }
      
      return true;
    });
    
    // Sort
    filtered.sort((a, b) => {
      let valA, valB;
      
      if (sortState.key === "default") {
        const haveA = subState[a.id]?.have ? 1 : 0;
        const haveB = subState[b.id]?.have ? 1 : 0;
        if (haveA !== haveB) return haveB - haveA;
        
        const wantA = subState[a.id]?.want ? 1 : 0;
        const wantB = subState[b.id]?.want ? 1 : 0;
        if (wantA !== wantB) return wantB - wantA;
        
        return a.name.localeCompare(b.name);
      }
      
      if (sortState.key === "have") {
        valA = subState[a.id]?.have ? 1 : 0;
        valB = subState[b.id]?.have ? 1 : 0;
      } else if (sortState.key === "want") {
        valA = subState[a.id]?.want ? 1 : 0;
        valB = subState[b.id]?.want ? 1 : 0;
      } else if (sortState.key === "name") {
        valA = a.name;
        valB = b.name;
      } else if (sortState.key === "effect") {
        valA = a.effect;
        valB = b.effect;
      } else if (sortState.key === "class") {
        valA = getItemCategory(a.id, a.class, a.name);
        valB = getItemCategory(b.id, b.class, b.name);
      } else if (sortState.key === "id") {
        valA = a.id;
        valB = b.id;
      }
      
      if (typeof valA === "string") {
        const cmp = valA.localeCompare(valB);
        return sortState.dir === "asc" ? cmp : -cmp;
      } else {
        const diff = valA - valB;
        if (diff !== 0) return sortState.dir === "asc" ? diff : -diff;
        return a.name.localeCompare(b.name);
      }
    });
    
    const counts = getListCounts(listName, subState);
    const pct = counts.total ? Math.round((counts.have / counts.total) * 100) : 0;
    
    const tableRows = filtered.map(item => {
      const isHave = !!subState[item.id]?.have;
      const isWant = !!subState[item.id]?.want;
      const catClass = getItemCategory(item.id, item.class, item.name);
      
      return `
        <tr class="dt-row ${isHave ? 'dt-row--have' : ''} ${isWant ? 'dt-row--want' : ''}" id="dt-row-${item.id}">
          <td class="dt-col-check">
            <input type="checkbox" class="dt-checkbox" ${isHave ? 'checked' : ''} 
              onchange="window.toggleTrackerHave('${listName}', ${item.id}, this.checked)">
          </td>
          <td class="dt-col-star">
            <button class="dt-star-btn ${isWant ? 'active' : ''}" id="dt-star-${item.id}"
              onclick="window.toggleTrackerWant('${listName}', ${item.id})">
              ${isWant ? '★' : '☆'}
            </button>
          </td>
          <td class="dt-col-icon">
            ${renderItemIcon(item.id)}
          </td>
          <td class="dt-col-item">
            <a href="${typeof itemUrl === 'function' ? itemUrl(item.id) : '?item=' + item.id}" onclick="event.preventDefault(); window.navigateToTrackerItem(${item.id});" class="item-link">${item.name}</a>
          </td>
          <td class="dt-col-effect">
            ${item.effect}
          </td>
          <td class="dt-col-id">
            ${item.id}
          </td>
          ${isDeposit ? `<td class="dt-col-class">${catClass}</td>` : ''}
        </tr>
      `;
    }).join('');

    let classFilterHtml = "";
    let subfilterHtml = "";
    if (isDeposit) {
      classFilterHtml = `
        <div class="dt-class-filters">
          <button class="dt-class-btn ${currentClassFilter === 'all' ? 'active' : ''}" onclick="window.setTrackerClassFilter('Deposit List', 'all')">All</button>
          <button class="dt-class-btn ${currentClassFilter === 'card' ? 'active' : ''}" onclick="window.setTrackerClassFilter('Deposit List', 'card')">Cards</button>
          <button class="dt-class-btn ${currentClassFilter === 'equip/costume' ? 'active' : ''}" onclick="window.setTrackerClassFilter('Deposit List', 'equip/costume')">Equip/Costume</button>
        </div>
      `;

      const sourceCounts = {};
      const locationCounts = {};
      items.forEach(item => {
        if (item.source) sourceCounts[item.source] = (sourceCounts[item.source] || 0) + 1;
        if (item.location) locationCounts[item.location] = (locationCounts[item.location] || 0) + 1;
      });

      const sourceOptions = SOURCE_GROUPS_ORDER
        .filter(g => sourceCounts[g])
        .map(g => `<option value="${g}" ${currentSourceFilter === g ? 'selected' : ''}>${g} (${sourceCounts[g]})</option>`)
        .join('');

      const locationOptions = LOCATION_GROUPS_ORDER
        .filter(g => locationCounts[g])
        .map(g => `<option value="${g}" ${currentLocationFilter === g ? 'selected' : ''}>${g} (${locationCounts[g]})</option>`)
        .join('');

      const isCardClass = currentClassFilter === 'card';
      const hasSubfilter = currentSourceFilter !== 'all' || currentLocationFilter !== 'all';

      subfilterHtml = `
        <div class="dt-subfilter-bar">
          <div class="dt-select-group ${currentSourceFilter !== 'all' ? 'active' : ''}">
            <span class="dt-select-label">Source</span>
            <select class="dt-filter-select" onchange="window.setTrackerSourceFilter('Deposit List', this.value)" aria-label="Filter by Source">
              <option value="all">All</option>
              ${sourceOptions}
            </select>
          </div>
          <div class="dt-select-group ${currentLocationFilter !== 'all' ? 'active' : ''} ${isCardClass ? 'disabled' : ''}">
            <span class="dt-select-label">Location</span>
            <select class="dt-filter-select" ${isCardClass ? 'disabled title="Location does not apply to Cards"' : ''} onchange="window.setTrackerLocationFilter('Deposit List', this.value)" aria-label="Filter by Location">
              <option value="all">All</option>
              ${locationOptions}
            </select>
          </div>
          ${hasSubfilter ? `
            <button class="dt-subfilter-clear" onclick="window.clearTrackerSubfilters('Deposit List')" title="Reset Source & Location filters">× Reset</button>
          ` : ''}
        </div>
      `;
    }

    mainContainer.innerHTML = `
      <div class="lab-main">
        <div class="lab-section">
          <div class="lab-section-header">
            <span class="lab-section-title">
              <span class="lab-section-icon" data-svg-icon="tracker14"></span>
              ${isDeposit ? "Equipment & Costume Deposits" : "Card Unlocks"}
            </span>
            <span class="lab-section-meta">${counts.have} of ${counts.total} collected (${pct}%) — ${counts.want} wanted</span>
          </div>
          
          <div class="dt-toolbar">
            <div class="dt-search-group">
              <div class="dt-search-wrapper">
                <span class="dt-search-icon">🔍</span>
                <input type="text" class="dt-search-input" placeholder="Search by name or ID…" 
                  value="${currentSearchQuery.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}" oninput="window.handleTrackerSearch('${listName}', this.value)">
                <button class="btn btn-sm" onclick="window.clearTrackerSearch('${listName}')" 
                  style="padding: 0 5px; height: 20px; line-height: 1; margin-left: 4px; flex-shrink: 0;" title="Clear search">×</button>
              </div>
              <label class="checkbox-label dt-desc-toggle" title="Search item descriptions">
                <input type="checkbox" class="dt-checkbox" ${currentSearchDesc ? 'checked' : ''} 
                  onchange="window.toggleTrackerDescSearch('${listName}', this.checked)" autocomplete="off">
                <span>Desc</span>
              </label>
            </div>
            
            ${classFilterHtml}
            
            <div class="dt-filter-bar">
              <button class="dt-filter-btn ${currentFilter === 'all' ? 'active' : ''}" onclick="window.setTrackerFilter('${listName}', 'all')">All</button>
              <button class="dt-filter-btn ${currentFilter === 'need' ? 'active' : ''}" onclick="window.setTrackerFilter('${listName}', 'need')">Need</button>
              <button class="dt-filter-btn ${currentFilter === 'want' ? 'active' : ''}" onclick="window.setTrackerFilter('${listName}', 'want')">Want</button>
              <button class="dt-filter-btn ${currentFilter === 'have' ? 'active' : ''}" onclick="window.setTrackerFilter('${listName}', 'have')">Have</button>
            </div>
          </div>
          
          ${subfilterHtml}
          
          <div class="dt-table-wrapper">
            <table class="dt-table">
              <thead>
                <tr>
                  <th class="dt-col-check dt-sortable" onclick="window.handleTrackerSort('${listName}', 'have')">Have${getSortIndicator('have')}</th>
                  <th class="dt-col-star dt-sortable" onclick="window.handleTrackerSort('${listName}', 'want')">Want${getSortIndicator('want')}</th>
                  <th class="dt-col-icon">Icon</th>
                  <th class="dt-col-item dt-sortable" onclick="window.handleTrackerSort('${listName}', 'name')">Item Name${getSortIndicator('name')}</th>
                  <th class="dt-col-effect dt-sortable" onclick="window.handleTrackerSort('${listName}', 'effect')">Effect${getSortIndicator('effect')}</th>
                  <th class="dt-col-id dt-sortable" onclick="window.handleTrackerSort('${listName}', 'id')">ID${getSortIndicator('id')}</th>
                  ${isDeposit ? `<th class="dt-col-class dt-sortable" onclick="window.handleTrackerSort('${listName}', 'class')">Class${getSortIndicator('class')}</th>` : ''}
                </tr>
              </thead>
              <tbody>
                ${tableRows || `<tr><td colspan="${isDeposit ? 7 : 6}" class="empty-msg-centered">No items found matching the filter.</td></tr>`}
              </tbody>
            </table>
          </div>

          <div class="dt-footer-actions">
            <div class="dt-footer-group">
              <button class="dt-footer-btn" onclick="window.importTrackerFromCsv('${listName}')" title="Import progress from CSV">
                ↑ Import CSV
              </button>
              <button class="dt-footer-btn" onclick="window.exportTrackerToCsv('${listName}')" title="Export progress to CSV">
                ↓ Export CSV
              </button>
            </div>
            <div class="dt-footer-group">
              <button class="dt-footer-btn dt-footer-btn--select" onclick="window.trackerSelectAll('${listName}')" title="Mark all items as Have">
                ✓ Select All
              </button>
              <button class="dt-footer-btn dt-footer-btn--clear" onclick="window.trackerClearAll('${listName}')" title="Mark all items as Not Have">
                ✕ Clear All
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
    
    if (window.applySvgIcons) window.applySvgIcons(mainContainer);
    
    if (searchActive) {
      const searchInput = mainContainer.querySelector('.dt-search-input');
      if (searchInput) {
        searchInput.focus();
        searchInput.setSelectionRange(cursorStart, cursorEnd);
      }
    }
  }

  function trackerRenderDeposits() {
    trackerRenderList("Deposit List", trackerState.deposits);
  }

  function trackerRenderUnlocks() {
    trackerRenderList("Unlock List", trackerState.unlocks);
  }

  // ===== GLOBAL INTERACTION HANDLERS =====

  window.toggleTrackerHave = function(listName, itemId, checked) {
    loadTrackerState();
    const subState = listName === "Deposit List" ? trackerState.deposits : trackerState.unlocks;
    if (!subState[itemId]) subState[itemId] = {};
    subState[itemId].have = checked;
    subState[itemId].updatedAt = Date.now();
    saveTrackerState();
    
    const row = document.getElementById(`dt-row-${itemId}`);
    if (row) {
      if (checked) row.classList.add('dt-row--have');
      else row.classList.remove('dt-row--have');
    }
  };

  window.toggleTrackerWant = function(listName, itemId) {
    loadTrackerState();
    const subState = listName === "Deposit List" ? trackerState.deposits : trackerState.unlocks;
    if (!subState[itemId]) subState[itemId] = {};
    
    const isWant = !subState[itemId].want;
    subState[itemId].want = isWant;
    subState[itemId].updatedAt = Date.now();
    saveTrackerState();
    
    const row = document.getElementById(`dt-row-${itemId}`);
    if (row) {
      if (isWant) row.classList.add('dt-row--want');
      else row.classList.remove('dt-row--want');
    }
    
    const starBtn = document.getElementById(`dt-star-${itemId}`);
    if (starBtn) {
      if (isWant) {
        starBtn.classList.add('active');
        starBtn.textContent = '★';
      } else {
        starBtn.classList.remove('active');
        starBtn.textContent = '☆';
      }
    }
  };

  function updateTrackerURL() {
    if (window.state?.suppressUrlUpdate) return;
    if (typeof updateURL === 'function' && (window.state?.currentTab === 'lab-tracker-deposits' || window.state?.currentTab === 'lab-tracker-unlocks')) {
      updateURL(null, null, false);
    }
  }

  window.syncTrackerStateFromURL = function(urlParams) {
    const params = urlParams || new URLSearchParams(window.location.search);
    const tab = params.get('tab');
    if (tab === 'lab-tracker-deposits' || tab === 'lab-tracker-unlocks') {
      lastTab = tab === 'lab-tracker-deposits' ? 'Deposit List' : 'Unlock List';
      currentSearchQuery = params.get('ts') || "";
      currentSearchDesc = params.get('td') === '1';
      const tf = params.get('tf');
      currentFilter = (tf === 'need' || tf === 'want' || tf === 'have') ? tf : 'all';
      const tc = params.get('tc');
      currentClassFilter = (tab === 'lab-tracker-deposits' && (tc === 'card' || tc === 'equip/costume')) ? tc : 'all';
      const tsrc = params.get('tsrc');
      currentSourceFilter = (tab === 'lab-tracker-deposits' && tsrc && SOURCE_GROUPS_ORDER.includes(tsrc)) ? tsrc : 'all';
      const tloc = params.get('tloc');
      currentLocationFilter = (tab === 'lab-tracker-deposits' && currentClassFilter !== 'card' && tloc && LOCATION_GROUPS_ORDER.includes(tloc)) ? tloc : 'all';
    }
  };

  window.applyTrackerURLParams = function(url) {
    const isTrackerListTab = window.state && (
      window.state.currentTab === 'lab-tracker-deposits' ||
      window.state.currentTab === 'lab-tracker-unlocks'
    );
    if (isTrackerListTab) {
      if (currentSearchQuery) url.searchParams.set('ts', currentSearchQuery);
      else url.searchParams.delete('ts');

      if (currentSearchDesc) url.searchParams.set('td', '1');
      else url.searchParams.delete('td');

      if (currentFilter && currentFilter !== 'all') url.searchParams.set('tf', currentFilter);
      else url.searchParams.delete('tf');

      if (window.state.currentTab === 'lab-tracker-deposits' && currentClassFilter && currentClassFilter !== 'all') {
        url.searchParams.set('tc', currentClassFilter);
      } else {
        url.searchParams.delete('tc');
      }

      if (window.state.currentTab === 'lab-tracker-deposits' && currentSourceFilter && currentSourceFilter !== 'all') {
        url.searchParams.set('tsrc', currentSourceFilter);
      } else {
        url.searchParams.delete('tsrc');
      }

      if (window.state.currentTab === 'lab-tracker-deposits' && currentLocationFilter && currentLocationFilter !== 'all') {
        url.searchParams.set('tloc', currentLocationFilter);
      } else {
        url.searchParams.delete('tloc');
      }
    } else {
      ['ts', 'td', 'tf', 'tc', 'tsrc', 'tloc'].forEach(k => url.searchParams.delete(k));
    }
  };

  let searchTimeout = null;
  window.handleTrackerSearch = function(listName, query) {
    currentSearchQuery = query;
    if (searchTimeout) clearTimeout(searchTimeout);
    searchTimeout = setTimeout(() => {
      if (listName === "Deposit List") trackerRenderDeposits();
      else trackerRenderUnlocks();
      updateTrackerURL();
    }, 200);
  };

  window.toggleTrackerDescSearch = function(listName, checked) {
    currentSearchDesc = !!checked;
    if (listName === "Deposit List") trackerRenderDeposits();
    else trackerRenderUnlocks();
    updateTrackerURL();
  };

  window.clearTrackerSearch = function(listName) {
    currentSearchQuery = "";
    if (searchTimeout) clearTimeout(searchTimeout);
    if (listName === "Deposit List") trackerRenderDeposits();
    else trackerRenderUnlocks();
    updateTrackerURL();
  };

  window.trackerSelectAll = function(listName) {
    if (!confirm(`Are you sure you want to mark ALL items in ${listName} as 'Have'?`)) return;
    loadTrackerState();
    const stateKey = listName === "Deposit List" ? "deposits" : "unlocks";
    const subState = trackerState[stateKey];
    const listData = DATA.itemLists?.find(l => l.name === listName);
    if (!listData || !listData.items) return;
    
    const now = Date.now();
    listData.items.forEach(id => {
      if (!subState[id]) subState[id] = { have: false, want: false };
      subState[id].have = true;
      subState[id].updatedAt = now;
    });
    
    saveTrackerState();
    if (listName === "Deposit List") trackerRenderDeposits();
    else trackerRenderUnlocks();
  };

  window.trackerClearAll = function(listName) {
    if (!confirm(`Are you sure you want to clear all progress for ${listName}? This action cannot be undone.`)) {
      return;
    }
    loadTrackerState();
    const stateKey = listName === "Deposit List" ? "deposits" : "unlocks";
    const subState = trackerState[stateKey];
    const listData = DATA.itemLists?.find(l => l.name === listName);
    if (!listData || !listData.items) return;
    
    const now = Date.now();
    listData.items.forEach(id => {
      if (subState[id]) {
        subState[id].have = false;
        subState[id].updatedAt = now;
      }
    });
    
    saveTrackerState();
    if (listName === "Deposit List") trackerRenderDeposits();
    else trackerRenderUnlocks();
  };

  window.setTrackerFilter = function(listName, filter) {
    currentFilter = filter;
    if (listName === "Deposit List") trackerRenderDeposits();
    else trackerRenderUnlocks();
    updateTrackerURL();
  };

  window.setTrackerClassFilter = function(listName, filter) {
    currentClassFilter = filter;
    if (filter === 'card') {
      currentLocationFilter = 'all';
    }
    trackerRenderDeposits();
    updateTrackerURL();
  };

  window.setTrackerSourceFilter = function(listName, source) {
    currentSourceFilter = source || 'all';
    trackerRenderDeposits();
    updateTrackerURL();
  };

  window.setTrackerLocationFilter = function(listName, location) {
    currentLocationFilter = location || 'all';
    trackerRenderDeposits();
    updateTrackerURL();
  };

  window.clearTrackerSubfilters = function(listName) {
    currentSourceFilter = 'all';
    currentLocationFilter = 'all';
    trackerRenderDeposits();
    updateTrackerURL();
  };

  window.handleTrackerSort = function(listName, key) {
    if (sortState.key === key) {
      sortState.dir = sortState.dir === "asc" ? "desc" : "asc";
    } else {
      sortState.key = key;
      sortState.dir = "asc";
    }
    if (listName === "Deposit List") trackerRenderDeposits();
    else trackerRenderUnlocks();
  };

  window.navigateToTrackerItem = function(itemId) {
    if (typeof navigateToItem === 'function') {
      navigateToItem(itemId);
    }
  };

  window.toggleTrackerStatDetail = function(itemEl) {
    const details = itemEl.querySelector('.dt-stat-details');
    if (details) {
      if (details.style.display === 'none') {
        details.style.display = 'flex';
        itemEl.classList.add('active');
      } else {
        details.style.display = 'none';
        itemEl.classList.remove('active');
      }
    }
  };

  window.exportTrackerToCsv = function(listName) {
    loadTrackerState();
    const subState = listName === "Deposit List" ? trackerState.deposits : trackerState.unlocks;
    const listData = DATA.itemLists?.find(l => l.name === listName);
    if (!listData) return;
    
    const isDeposit = listName === "Deposit List";
    
    // Resolve item details
    const items = listData.items.map(id => {
      const itemInfo = DATA.items[id];
      return {
        id: id,
        name: itemInfo ? itemInfo.name : `Item #${id}`,
        effect: listData.effects?.[id] || "",
        class: listData.classes?.[id] || "",
        have: !!subState[id]?.have,
        want: !!subState[id]?.want
      };
    });
    
    // Sort by item name ascending
    items.sort((a, b) => a.name.localeCompare(b.name));
    
    // Build CSV
    const headers = ["Item Name", "ID", "Have", "Want", "Effect"];
    if (isDeposit) {
      headers.push("Class");
    }
    
    const rows = [headers];
    items.forEach(item => {
      const row = [
        item.name,
        item.id,
        item.have ? "Yes" : "No",
        item.want ? "Yes" : "No",
        item.effect
      ];
      if (isDeposit) {
        row.push(getItemCategory(item.id, item.class, item.name));
      }
      rows.push(row);
    });
    
    // Convert rows to CSV string
    const csvContent = rows.map(r => r.map(val => {
      const str = String(val).replace(/"/g, '""');
      return `"${str}"`;
    }).join(",")).join("\n");
    
    // Trigger download
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `${listName.replace(/\s+/g, "_").toLowerCase()}_export.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  window.importTrackerFromCsv = function(listName) {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.csv';
    input.onchange = e => {
      const file = e.target.files[0];
      if (!file) return;
      
      const reader = new FileReader();
      reader.onload = function(evt) {
        const text = evt.target.result;
        
        // Simple CSV parser
        const rows = [];
        let currentRow = [];
        let currentCell = '';
        let inQuotes = false;
        
        for (let i = 0; i < text.length; i++) {
          const char = text[i];
          const nextChar = text[i+1];
          
          if (char === '"') {
            if (inQuotes && nextChar === '"') {
              currentCell += '"';
              i++;
            } else {
              inQuotes = !inQuotes;
            }
          } else if (char === ',' && !inQuotes) {
            currentRow.push(currentCell.trim());
            currentCell = '';
          } else if ((char === '\n' || char === '\r') && !inQuotes) {
            if (char === '\r' && nextChar === '\n') i++;
            currentRow.push(currentCell.trim());
            rows.push(currentRow);
            currentRow = [];
            currentCell = '';
          } else {
            currentCell += char;
          }
        }
        if (currentCell !== '' || currentRow.length > 0) {
          currentRow.push(currentCell.trim());
          rows.push(currentRow);
        }
        
        // Sanity Check
        if (rows.length < 2) {
          alert("Invalid CSV: Not enough rows.");
          return;
        }
        const headers = rows[0];
        if (headers[0] !== "Item Name" || headers[1] !== "ID" || headers[2] !== "Have" || headers[3] !== "Want") {
          alert("Invalid CSV format. Make sure you are using a file generated by Export CSV.");
          return;
        }
        
        if (!confirm(`Are you sure you want to import this file? This will REPLACE your current saved tracker progress for ${listName}.`)) {
          return;
        }
        
        loadTrackerState();
        const subState = listName === "Deposit List" ? trackerState.deposits : trackerState.unlocks;
        
        // Clear current state for this list
        for (let key in subState) delete subState[key];
        
        for (let i = 1; i < rows.length; i++) {
          const row = rows[i];
          if (row.length < 4 || !row[1]) continue;
          
          const id = row[1];
          const have = row[2] === "Yes";
          const want = row[3] === "Yes";
          
          if (have || want) {
            subState[id] = { have, want, updatedAt: Date.now() };
          }
        }
        
        saveTrackerState();
        trackerRenderDashboard();
      };
      reader.readAsText(file);
    };
    input.click();
  };

  // Register parent & children tabs under Labs
  window.registerLabExperiment?.('lab-tracker', {
    tabId:        'lab-tracker',
    title:        'Deposit & Unlock Tracker',
    sidebarLabel: 'Deposit & Unlock Tracker',
    sidebarIcon:  window.SVG_ICONS?.tracker14 || '',
    renderMain:   trackerRenderDashboard,
    children: [
      { tabId: 'lab-tracker',          sidebarLabel: 'Summary',      sidebarIcon: window.SVG_ICONS?.summary14 || '', renderMain: trackerRenderDashboard },
      { tabId: 'lab-tracker-deposits', sidebarLabel: 'Deposit List', sidebarIcon: window.SVG_ICONS?.deposit14 || '', renderMain: trackerRenderDeposits },
      { tabId: 'lab-tracker-unlocks',  sidebarLabel: 'Unlock List',  sidebarIcon: window.SVG_ICONS?.unlock14 || '',  renderMain: trackerRenderUnlocks },
    ]
  });
})();
