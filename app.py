import os
import time
import requests
import feedparser
from bs4 import BeautifulSoup
from flask import Flask, jsonify, render_template, request

app = Flask(__name__)

# Constants
FEED_URL = "https://docs.cloud.google.com/feeds/bigquery-release-notes.xml"
CACHE_TTL = 3600  # 1 hour cache lifetime in seconds

# Simple In-Memory Cache
cache = {
    "data": None,
    "last_fetched": 0
}

def parse_entry_content(html_content):
    """
    Parses the Atom entry's HTML content and splits it into individual updates
    grouped by their type (Feature, Issue, Deprecation, etc.).
    """
    soup = BeautifulSoup(html_content, 'html.parser')
    updates = []
    
    # Check if there's any content before the first h3 header
    first_h3 = soup.find('h3')
    if first_h3:
        pre_parts = []
        for child in soup.children:
            if child == first_h3:
                break
            pre_parts.append(str(child))
        pre_content = "".join(pre_parts).strip()
        if pre_content:
            updates.append({
                "type": "General",
                "content": pre_content
            })
            
    # Find all h3 tags and group their content
    h3_tags = soup.find_all('h3')
    if not h3_tags:
        # If there are no h3 headers, treat the whole content as a single update
        content_str = str(soup).strip()
        if content_str:
            updates.append({
                "type": "General",
                "content": content_str
            })
        return updates
        
    for h3 in h3_tags:
        update_type = h3.get_text().strip()
        
        # Collect all subsequent siblings until the next h3 tag
        content_parts = []
        sibling = h3.next_sibling
        while sibling and sibling.name != 'h3':
            content_parts.append(str(sibling))
            sibling = sibling.next_sibling
            
        update_content = "".join(content_parts).strip()
        updates.append({
            "type": update_type,
            "content": update_content
        })
        
    return updates

def fetch_and_parse_feed(force_refresh=False):
    """
    Fetches the feed from the URL and parses it.
    Uses cached data if available and fresh.
    """
    current_time = time.time()
    
    if not force_refresh and cache["data"] and (current_time - cache["last_fetched"] < CACHE_TTL):
        return cache["data"], "cache"
        
    try:
        # Fetch the feed XML using requests to specify timeout
        response = requests.get(FEED_URL, timeout=15)
        response.raise_for_status()
        
        # Parse feed with feedparser
        feed_parsed = feedparser.parse(response.content)
        
        parsed_entries = []
        for entry in feed_parsed.entries:
            # The title contains the date (e.g., "June 15, 2026")
            date_str = entry.title
            entry_id = entry.id
            updated_str = entry.get("updated", "")
            alternate_link = entry.link
            
            # Extract HTML content
            html_content = ""
            if "content" in entry and len(entry.content) > 0:
                html_content = entry.content[0].value
            elif "summary" in entry:
                html_content = entry.summary
                
            updates = parse_entry_content(html_content)
            
            parsed_entries.append({
                "date": date_str,
                "id": entry_id,
                "updated": updated_str,
                "link": alternate_link,
                "updates": updates
            })
            
        # Update cache
        cache["data"] = parsed_entries
        cache["last_fetched"] = current_time
        return parsed_entries, "network"
        
    except Exception as e:
        print(f"Error fetching feed: {e}")
        # Return stale cache if available, else re-raise
        if cache["data"]:
            return cache["data"], "stale_cache"
        raise e

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/notes')
def get_notes():
    force_refresh = request.args.get('refresh', 'false').lower() == 'true'
    try:
        data, source = fetch_and_parse_feed(force_refresh=force_refresh)
        return jsonify({
            "status": "success",
            "source": source,
            "last_updated": time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(cache["last_fetched"])),
            "data": data
        })
    except Exception as e:
        return jsonify({
            "status": "error",
            "message": str(e)
        }), 500

if __name__ == '__main__':
    # Running on port 5000 by default
    app.run(host='0.0.0.0', port=5000, debug=True)
