# Lightweight Web Search Agent

## Overview
A simple, deterministic web automation agent that searches for user-requested tasks on the web. It identifies the appropriate website, navigates there, performs a search, and returns the results page URL.

## Key Features

### 1. **Automatic Website Detection**
- **Movie tickets** → BookMyShow
- **Flights** → Google Flights
- **Hotels** → Booking.com
- **Restaurants** → Zomato
- **Books** → Goodreads
- **Products** → Amazon
- **Default** → Google Search

### 2. **Smart Search Query Extraction**
- Removes common phrases like "search for", "book", "find", "show me"
- Extracts the core search query
- Example: "book movie tickets for Inception" → "Inception"

### 3. **Deterministic Navigation**
- Opens the detected website
- Finds the search input field
- Types the extracted query
- Presses Enter to search
- Returns the final URL and page title

## API Usage

### Endpoint
```
POST /api/agent/run
Content-Type: application/json
```

### Request Body
```json
{
  "task": "book movie tickets for Inception"
}
```

### Response
```json
{
  "ok": true,
  "task": "book movie tickets for Inception",
  "website": "BookMyShow",
  "finalUrl": "https://www.bookmyshow.com/search/?q=Inception",
  "title": "Search Results",
  "searchQuery": "Inception",
  "message": "Successfully navigated to BookMyShow search results for \"Inception\""
}
```

## Examples

### Movie Booking
```bash
curl -X POST http://localhost:3000/api/agent/run \
  -H "Content-Type: application/json" \
  -d '{"task": "book movie tickets for Dune Part 2"}'
```

### Flight Search
```bash
curl -X POST http://localhost:3000/api/agent/run \
  -H "Content-Type: application/json" \
  -d '{"task": "find flights from New York to London"}'
```

### Restaurant Discovery
```bash
curl -X POST http://localhost:3000/api/agent/run \
  -H "Content-Type: application/json" \
  -d '{"task": "find Italian restaurants near me"}'
```

### Product Search
```bash
curl -X POST http://localhost:3000/api/agent/run \
  -H "Content-Type: application/json" \
  -d '{"task": "search for wireless headphones"}'
```

## Architecture

### Files
- `server/routes/agent.ts` - API endpoint handler
- `server/services/web-search-agent.ts` - Core agent logic
- `server/index.ts` - Server setup (no changes needed)

### Flow
1. User sends task via API
2. Agent detects appropriate website
3. Agent extracts search query
4. Browser navigates to website
5. Search field is filled and submitted
6. Final URL and page title returned to user

## Design Principles

✅ **Lightweight** - Minimal code, no complex planning
✅ **Deterministic** - Same input always produces same website choice
✅ **Non-intrusive** - Stops at search results, no booking/payment attempts
✅ **Extensible** - Easy to add new website mappings
✅ **Fast** - ~2-3 seconds per search
✅ **Reliable** - Handles multiple search input selector variations

## Limitations

- Only searches; does not complete transactions
- Relies on keyword matching for website detection
- May not work for sites with JavaScript-heavy search
- No support for multi-field forms
- No account login support

## Future Enhancements

- Add more website mappings
- Support for additional search parameters (dates, location)
- Error recovery for failed searches
- Screenshot capture of results page
- OCR support for verification
