import json
d = json.load(open('data/news.json'))
assert isinstance(d.get('items'), list), 'news.json: items must be a list'
print('news-json-valid: PASS')
