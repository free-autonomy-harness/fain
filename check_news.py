import json
import sys

with open('data/news.json') as f:
    d = json.load(f)
assert isinstance(d.get('items'), list), 'news.json: items must be a list'
print("news-json-valid: OK")
