const searchInput = document.getElementById('searchQuery');
const resultsDiv = document.getElementById('results');
const statusText = document.getElementById('status');
const counterText = document.getElementById('counter');

let fullCacheData = null; 
let typingDebounceTimer;
let activeSliceTimer;
let currentSearchId = 0;

// Automatically create and insert the Year Filter dropdown next to searchInput
const yearSelect = document.createElement('select');
yearSelect.id = 'yearFilter';
yearSelect.className = 'year-select';
yearSelect.setAttribute('aria-label', 'Filter by year');
yearSelect.innerHTML = '<option value="">All Years</option>';
if (searchInput && searchInput.parentNode) {
    searchInput.parentNode.appendChild(yearSelect);
}

// Normalize extra spaces so "Jimmy Carter" matches "Jimmy  Carter"
function normalizeSpaces(str) {
    return String(str || '').replace(/\s+/g, ' ').trim();
}

async function initDatabase() {
    statusText.textContent = "Connecting to 'search.json' dataset file...";
    try {
        const response = await fetch('search.json');
        if (!response.ok) throw new Error("File not found or local server missing.");
        
        const rawData = await response.json();
        const yearSet = new Set();

        fullCacheData = rawData.map(item => {
            const year = (item.articleID && item.articleID.length >= 4)
                ? item.articleID.substring(0, 4)
                : '';
            if (/^\d{4}$/.test(year)) {
                yearSet.add(year);
            }

            const combined = [
                item.title,
                item.tags,
                item.notable,
                item.author,
                item.articleID,
                item.notes && item.notes !== "NULL" ? item.notes : ""
            ].join(" ");

            return {
                ...item,
                _year: year,
                _searchHaystack: normalizeSpaces(combined).toLowerCase()
            };
        });

        // Populate Year dropdown in chronological order
        Array.from(yearSet).sort().forEach(yr => {
            const option = document.createElement('option');
            option.value = yr;
            option.textContent = yr;
            yearSelect.appendChild(option);
        });

        statusText.textContent = `Successfully connected to repository database (${fullCacheData.length} records active). Ready to search!`;
    } catch (err) {
        statusText.innerHTML = `<span style="color: #dc2626; font-weight:600;">Security Error: Browser blocked local file reading via file:// protocol. Make sure your Python server is running!</span>`;
        console.error(err);
    }
}

initDatabase();

function triggerSearch(immediate = false) {
    clearTimeout(typingDebounceTimer);
    clearTimeout(activeSliceTimer);
    currentSearchId++;

    const query = normalizeSpaces(searchInput.value);
    const selectedYear = yearSelect.value;

    if (!fullCacheData) {
        statusText.textContent = "Please wait, database file is still connecting or blocked by local environment access rules.";
        return;
    }

    // Allow browsing a full year even if the text box is empty
    if (query.length < 2 && !selectedYear) {
        resultsDiv.innerHTML = '';
        counterText.textContent = "Matches: 0";
        statusText.textContent = "Type at least 2 characters or select a year to filter records...";
        return;
    }

    const run = () => {
        const latestQuery = normalizeSpaces(searchInput.value);
        const latestYear = yearSelect.value;
        if (latestQuery.length >= 2 || latestYear) {
            performFiltering(latestQuery, latestYear, currentSearchId);
        }
    };

    if (immediate) {
        run();
    } else {
        typingDebounceTimer = setTimeout(run, 350);
    }
}

searchInput.addEventListener('input', () => triggerSearch(false));
yearSelect.addEventListener('change', () => triggerSearch(true));

// Event delegation for clickable tag pills
resultsDiv.addEventListener('click', function(e) {
    const pill = e.target.closest('.tag-pill');
    if (!pill) return;

    const tagValue = pill.dataset.tag;
    if (tagValue) {
        searchInput.value = tagValue;
        triggerSearch(true);
        searchInput.focus();
    }
});

function performFiltering(query, selectedYear, searchId) {
    if (searchId !== currentSearchId) return;

    resultsDiv.innerHTML = '';
    const lowercaseQuery = query.toLowerCase();
    const hasTextQuery = lowercaseQuery.length >= 2;
    let matchCount = 0;
    let i = 0;

    function processSlice() {
        if (searchId !== currentSearchId) return;

        const sliceLimit = Math.min(i + 250, fullCacheData.length);
        const fragment = document.createDocumentFragment();
        
        for (; i < sliceLimit; i++) {
            const item = fullCacheData[i];

            if (selectedYear && item._year !== selectedYear) continue;
            if (hasTextQuery && !item._searchHaystack.includes(lowercaseQuery)) continue;

            matchCount++;
            if (matchCount <= 200) {
                fragment.appendChild(createResultCard(item, hasTextQuery ? query : ''));
            }
        }

        resultsDiv.appendChild(fragment);
        counterText.textContent = `Matches: ${matchCount}`;

        if (i < fullCacheData.length) {
            statusText.textContent = `Filtering database index entries... ${Math.round((i / fullCacheData.length) * 100)}% parsed`;
            activeSliceTimer = setTimeout(processSlice, 1);
        } else {
            const capNote = matchCount > 200 ? ` (showing first 200)` : '';
            statusText.textContent = `Scan complete! Found ${matchCount} corresponding match profiles${capNote} out of ${fullCacheData.length} rows.`;
        }
    }

    processSlice();
}

function escapeHTML(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function escapeRegExp(string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function highlightText(text, searchStr) {
    const safeText = escapeHTML(text);
    if (!safeText || !searchStr) return safeText;

    // Match across single or multiple whitespace characters seamlessly
    const pattern = escapeRegExp(searchStr.trim()).replace(/\s+/g, '\\s+');
    const regex = new RegExp(`(${pattern})`, 'gi');
    return safeText.replace(regex, '<mark>$1</mark>');
}

function renderTagPills(tagsString, currentQuery) {
    if (!tagsString || !tagsString.trim()) {
        return '<span class="meta-value">Uncategorized</span>';
    }

    const tags = tagsString
        .split(';')
        .map(t => t.trim())
        .filter(Boolean);

    if (tags.length === 0) {
        return '<span class="meta-value">Uncategorized</span>';
    }

    const pillsHtml = tags.map(tag => {
        const safeAttr = escapeHTML(tag);
        const highlightedLabel = highlightText(tag, currentQuery);
        return `<button type="button" class="tag-pill" data-tag="${safeAttr}" title="Filter by tag: ${safeAttr}">${highlightedLabel}</button>`;
    }).join('');

    return `<div class="tag-list">${pillsHtml}</div>`;
}

function createResultCard(item, currentQuery) {
    let formattedDate = 'Unknown';
    let pageNumber = 'Unknown';
    
    if (item.articleID && item.articleID.length >= 8) {
        const rawId = item.articleID;
        const year = rawId.substring(0, 4);
        const month = rawId.substring(4, 6);
        const day = rawId.substring(6, 8);
        formattedDate = `${month}/${day}/${year}`;
        
        const segments = rawId.split('-');
        if (segments.length > 1) {
            pageNumber = parseInt(segments[1], 10).toString();
        }
    }

    const card = document.createElement('div');
    card.className = 'card';
    
    const displayTitle = highlightText(item.title, currentQuery);
    const displayAuthor = highlightText(item.author, currentQuery);
    const displayNotable = highlightText(item.notable, currentQuery);
    const displayArticleID = highlightText(item.articleID, currentQuery);
    const displayNotes = item.notes && item.notes !== 'NULL' ? highlightText(item.notes, currentQuery) : '';
    const displayTags = renderTagPills(item.tags, currentQuery);

    card.innerHTML = `
        <div class="card-header">
            <h3 class="card-title">${displayTitle || 'Untitled Article'}</h3>
            <span class="badge">ID: ${escapeHTML(item.sID || 'N/A')}</span>
        </div>
        <div class="meta-line"><strong>Issue Date:</strong> <span class="meta-value">${formattedDate}</span></div>
        <div class="meta-line"><strong>Page #:</strong> <span class="meta-value">${pageNumber}</span></div>
        <div class="meta-line"><strong>Article Key:</strong> <span class="meta-value">${displayArticleID}</span></div>
        <div class="meta-line"><strong>Author:</strong> <span class="meta-value">${displayAuthor.trim() ? displayAuthor : 'Anonymous'}</span></div>
        <div class="meta-line"><strong>Notable Entities:</strong> <span class="meta-value">${displayNotable.trim() ? displayNotable : 'None'}</span></div>
        <div class="meta-line"><strong>Tags:</strong> ${displayTags}</div>
        ${displayNotes ? `<div class="meta-line"><strong>Notes:</strong> <span class="meta-value">${displayNotes}</span></div>` : ''}
    `;
    
    return card;
}
