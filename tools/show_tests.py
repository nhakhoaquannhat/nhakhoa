import json,sys
s=open(sys.argv[1],encoding='utf-8').read()
body=s.split(' ',2)[2] if s.startswith('ERR') else s
msg=json.loads(body)['message']
j,_=json.JSONDecoder().raw_decode(msg.split('TEST_RESULT:',1)[1].strip())
for x in j:
    extra={k:v for k,v in x.items() if k not in('t','ok')}
    print(('PASS' if x['ok'] else 'FAIL' if x['ok'] is False else '????'), x['t'], '|', json.dumps(extra,ensure_ascii=False)[:int(sys.argv[2]) if len(sys.argv)>2 else 220])
