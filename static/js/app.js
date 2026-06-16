// ==========================================================================
// STATE MANAGEMENT
// ==========================================================================
let notesData = [];
let activeFilter = 'all';
let searchQuery = '';
let selectedUpdate = null;

// DOM Elements
const refreshBtn = document.getElementById('refresh-btn');
const spinnerIcon = document.getElementById('spinner-icon');
const lastUpdatedText = document.getElementById('last-updated-text');
const searchInput = document.getElementById('search-input');
const clearSearchBtn = document.getElementById('clear-search');
const filterPills = document.getElementById('filter-pills');
const loadingContainer = document.getElementById('loading-container');
const feedList = document.getElementById('feed-list');
const emptyState = document.getElementById('empty-state');

// Drawer Elements
const tweetDrawerOverlay = document.getElementById('tweet-drawer');
const tweetTextarea = document.getElementById('tweet-textarea');
const charCounter = document.getElementById('char-counter');
const charWarning = document.getElementById('char-warning');
const copyTweetBtn = document.getElementById('copy-tweet-btn');
const shareTweetBtn = document.getElementById('share-tweet-btn');
const closeDrawerBtn = document.getElementById('close-drawer-btn');

// Toast Element
const toast = document.getElementById('toast');
const toastMessage = document.getElementById('toast-message');

// ==========================================================================
// API CLIENT
// ==========================================================================
async function fetchReleaseNotes(forceRefresh = false) {
    showLoading(true);
    try {
        const response = await fetch(`/api/notes?refresh=${forceRefresh}`);
        if (!response.ok) throw new Error('Failed to fetch release notes');
        const result = await response.json();
        
        if (result.status === 'success') {
            notesData = result.data;
            updateSyncStatus(result.last_updated, result.source);
            renderFeed();
        } else {
            showToast('Error: ' + result.message);
        }
    } catch (error) {
        console.error(error);
        showToast('Connection error. Could not fetch updates.');
        if (notesData.length === 0) {
            showEmptyState(true);
        }
    } finally {
        showLoading(false);
    }
}

// ==========================================================================
// RENDERING PIPELINE
// ==========================================================================
function renderFeed() {
    if (!notesData || notesData.length === 0) {
        showEmptyState(true);
        return;
    }

    feedList.innerHTML = '';
    let renderedGroupsCount = 0;

    notesData.forEach(day => {
        // Filter the updates in this day based on search & pill filter
        const filteredUpdates = day.updates.filter(update => {
            // Pill filter match
            const matchesFilter = activeFilter === 'all' || update.type.toLowerCase() === activeFilter.toLowerCase();
            
            // Search text match (checks type and content)
            const plainText = stripHtml(update.content).toLowerCase();
            const typeText = update.type.toLowerCase();
            const query = searchQuery.toLowerCase();
            const matchesSearch = !searchQuery || plainText.includes(query) || typeText.includes(query) || day.date.toLowerCase().includes(query);
            
            return matchesFilter && matchesSearch;
        });

        // If there are matching updates, render the day card
        if (filteredUpdates.length > 0) {
            renderedGroupsCount++;
            
            const dayCard = document.createElement('article');
            dayCard.className = 'day-card';
            
            // Header
            const headerHtml = `
                <div class="day-header">
                    <h2>${day.date}</h2>
                    <a href="${day.link}" target="_blank" rel="noopener noreferrer" class="day-link">
                        <span>Official Notes</span>
                        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <line x1="7" y1="17" x2="17" y2="7"></line>
                            <polyline points="7 7 17 7 17 17"></polyline>
                        </svg>
                    </a>
                </div>
            `;
            
            // Updates list container
            const updatesContainer = document.createElement('div');
            updatesContainer.className = 'day-updates';
            
            filteredUpdates.forEach(update => {
                const updateItem = document.createElement('div');
                updateItem.className = 'update-item';
                if (selectedUpdate && selectedUpdate.id === `${day.id}_${update.type}`) {
                    updateItem.classList.add('selected');
                }
                
                // Set update data attribute for identification
                updateItem.dataset.dayId = day.id;
                updateItem.dataset.dayDate = day.date;
                updateItem.dataset.dayLink = day.link;
                updateItem.dataset.type = update.type;
                updateItem.dataset.content = update.content;
                
                const typeClass = update.type.toLowerCase();
                const badgeClass = ['feature', 'issue', 'change', 'deprecation'].includes(typeClass) ? typeClass : 'general';
                
                updateItem.innerHTML = `
                    <div class="update-type-col">
                        <span class="badge ${badgeClass}">${update.type}</span>
                    </div>
                    <div class="update-content-col">
                        ${update.content}
                    </div>
                    <div class="update-actions-col">
                        <button class="btn-icon tweet-btn-quick" title="Share update on X/Twitter" aria-label="Share update">
                            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
                                <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>
                            </svg>
                        </button>
                    </div>
                `;
                
                // Add event listeners
                updateItem.addEventListener('click', (e) => {
                    // If they clicked a link inside the content, let it open normally
                    if (e.target.tagName === 'A') return;
                    
                    selectUpdate(update, day, updateItem);
                });
                
                updatesContainer.appendChild(updateItem);
            });
            
            dayCard.innerHTML = headerHtml;
            dayCard.appendChild(updatesContainer);
            feedList.appendChild(dayCard);
        }
    });

    showEmptyState(renderedGroupsCount === 0);
}

// ==========================================================================
// TWEET COMPOSER LOGIC
// ==========================================================================
function selectUpdate(update, day, element) {
    // Toggle or update selected item
    document.querySelectorAll('.update-item').forEach(el => el.classList.remove('selected'));
    
    selectedUpdate = {
        id: `${day.id}_${update.type}`,
        type: update.type,
        content: update.content,
        date: day.date,
        link: day.link
    };
    
    element.classList.add('selected');
    
    // Auto-generate tweet draft
    const plainText = stripHtml(update.content);
    const typeLabel = `BigQuery [${update.type}]: `;
    const link = day.link;
    const hashtags = " #GoogleCloud #BigQuery";
    
    // Let's determine how long our text description can be.
    // Twitter character limit = 280.
    // Space taken by URL = 23.
    // Space taken by hashtags = 23 (including leading space).
    // Space taken by prefix = typeLabel.length.
    // Remaining space for description = 280 - 23 - 23 - typeLabel.length - 5 (extra safety & ellipses)
    const budget = 280 - 23 - 23 - typeLabel.length - 5;
    
    let description = plainText;
    if (description.length > budget) {
        description = description.substring(0, budget).trim() + "...";
    }
    
    const initialText = `${typeLabel}${description} \n\n${link}${hashtags}`;
    
    // Populate drawer and open it
    tweetTextarea.value = initialText;
    updateCharCounter();
    openDrawer(true);
}

function updateCharCounter() {
    const text = tweetTextarea.value;
    const count = calculateTwitterLength(text);
    
    charCounter.textContent = `${count} / 280`;
    
    // Visual indicators
    if (count > 280) {
        charCounter.className = 'character-counter danger';
        charWarning.classList.remove('hidden');
        shareTweetBtn.disabled = true;
        shareTweetBtn.style.opacity = '0.5';
    } else if (count > 250) {
        charCounter.className = 'character-counter warning';
        charWarning.classList.add('hidden');
        shareTweetBtn.disabled = false;
        shareTweetBtn.style.opacity = '1';
    } else {
        charCounter.className = 'character-counter';
        charWarning.classList.add('hidden');
        shareTweetBtn.disabled = false;
        shareTweetBtn.style.opacity = '1';
    }
}

// Twitter's URL-shortening calculation (all URLs = 23 chars)
function calculateTwitterLength(text) {
    const urlRegex = /https?:\/\/[^\s]+/g;
    let length = text.length;
    const urls = text.match(urlRegex);
    if (urls) {
        for (const url of urls) {
            length = length - url.length + 23;
        }
    }
    return length;
}

function openDrawer(isOpen) {
    if (isOpen) {
        tweetDrawerOverlay.classList.add('active');
    } else {
        tweetDrawerOverlay.classList.remove('active');
        // Clear selection indicator on close
        document.querySelectorAll('.update-item').forEach(el => el.classList.remove('selected'));
        selectedUpdate = null;
    }
}

// ==========================================================================
// INTERACTIVE ACTIONS
// ==========================================================================
function shareOnTwitter() {
    const text = tweetTextarea.value;
    const count = calculateTwitterLength(text);
    
    if (count > 280) {
        showToast('Text exceeds the 280 character limit!');
        return;
    }
    
    const intentUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`;
    window.open(intentUrl, '_blank', 'width=550,height=420,toolbar=no,location=no,status=no,menubar=no,scrollbars=yes,resizable=yes');
}

function copyTweetText() {
    const text = tweetTextarea.value;
    navigator.clipboard.writeText(text).then(() => {
        showToast('Tweet copied to clipboard!');
    }).catch(err => {
        console.error('Failed to copy: ', err);
        showToast('Failed to copy text.');
    });
}

// ==========================================================================
// UTILITY FUNCTIONS
// ==========================================================================
function stripHtml(html) {
    const temp = document.createElement("div");
    temp.innerHTML = html;
    
    // Replace <p> with spaces to avoid smashing sentences together
    const paragraphs = temp.querySelectorAll('p');
    paragraphs.forEach(p => {
        p.textContent = p.textContent + ' ';
    });
    
    return temp.textContent || temp.innerText || "";
}

function showLoading(isLoading) {
    if (isLoading) {
        loadingContainer.classList.remove('hidden');
        feedList.classList.add('hidden');
        emptyState.classList.add('hidden');
        spinnerIcon.classList.add('spinning');
        refreshBtn.disabled = true;
        document.querySelector('.status-indicator').className = 'status-indicator syncing';
        lastUpdatedText.textContent = 'Syncing...';
    } else {
        loadingContainer.classList.add('hidden');
        feedList.classList.remove('hidden');
        spinnerIcon.classList.remove('spinning');
        refreshBtn.disabled = false;
        document.querySelector('.status-indicator').className = 'status-indicator online';
    }
}

function showEmptyState(isEmpty) {
    if (isEmpty) {
        emptyState.classList.remove('hidden');
        feedList.classList.add('hidden');
    } else {
        emptyState.classList.add('hidden');
        feedList.classList.remove('hidden');
    }
}

function updateSyncStatus(timestamp, source) {
    let sourceLabel = '';
    if (source === 'cache') sourceLabel = ' (cached)';
    else if (source === 'stale_cache') sourceLabel = ' (stale)';
    else sourceLabel = ' (live)';
    
    lastUpdatedText.textContent = `Synced: ${timestamp}${sourceLabel}`;
}

function showToast(message) {
    toastMessage.textContent = message;
    toast.classList.add('visible');
    setTimeout(() => {
        toast.classList.remove('visible');
    }, 3000);
}

// ==========================================================================
// EVENT LISTENERS
// ==========================================================================
document.addEventListener('DOMContentLoaded', () => {
    // Initial fetch
    fetchReleaseNotes(false);
    
    // Refresh action
    refreshBtn.addEventListener('click', () => {
        fetchReleaseNotes(true);
    });
    
    // Search inputs
    searchInput.addEventListener('input', (e) => {
        searchQuery = e.target.value;
        if (searchQuery) {
            clearSearchBtn.classList.remove('hidden');
        } else {
            clearSearchBtn.classList.add('hidden');
        }
        renderFeed();
    });
    
    clearSearchBtn.addEventListener('click', () => {
        searchInput.value = '';
        searchQuery = '';
        clearSearchBtn.classList.add('hidden');
        renderFeed();
        searchInput.focus();
    });
    
    // Filter pills
    filterPills.addEventListener('click', (e) => {
        if (e.target.classList.contains('pill')) {
            document.querySelectorAll('.pill').forEach(p => p.classList.remove('active'));
            e.target.classList.add('active');
            activeFilter = e.target.dataset.type;
            renderFeed();
        }
    });
    
    // Drawer buttons
    tweetTextarea.addEventListener('input', updateCharCounter);
    shareTweetBtn.addEventListener('click', shareOnTwitter);
    copyTweetBtn.addEventListener('click', copyTweetText);
    closeDrawerBtn.addEventListener('click', () => openDrawer(false));
    
    // Close drawer on clicking overlay backdrop
    tweetDrawerOverlay.addEventListener('click', (e) => {
        if (e.target === tweetDrawerOverlay) {
            openDrawer(false);
        }
    });
});
