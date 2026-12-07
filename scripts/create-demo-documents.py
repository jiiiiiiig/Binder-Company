"""Deterministic public example documents; never reads operating rows or original files."""
import hashlib,json,pathlib
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
root=pathlib.Path(__file__).resolve().parent.parent
people=json.loads((root/'config/demo-showcase-people.json').read_text(encoding='utf-8'))
assert len(people)==12 and len({p['name'] for p in people})==12 and len({p['documentName'] for p in people})==12
assert all(not any(w in p['name'].lower()+p['documentName'].lower() for w in ['합성','synthetic']) for p in people)
destination=root/'config/demo-documents';destination.mkdir(parents=True,exist_ok=True)
pdfmetrics.registerFont(TTFont('DemoKorean',r'C:\Windows\Fonts\malgun.ttf'))
titles={'health':'개인별건강보험고지산출내역','pension':'국민연금보험료결정내역통보서','employment':'(고용)근로자내역','accident':'(산재)근로자내역'}
files=[]
for month in range(1,13):
 for kind,title in titles.items():
  name=f'insurance-2026-{month:02d}-{kind}.pdf';document=canvas.Canvas(str(destination/name),pagesize=(600,800),invariant=1,pageCompression=1)
  document.setTitle(f'BINDER 데모 보험내역 2026-{month:02d}');document.setAuthor('BINDER Demo')
  for index,person in enumerate(people):
   document.setFont('DemoKorean',18);document.setFillColorRGB(.1,.25,.35);document.drawString(36,750,title)
   document.setFont('DemoKorean',11);document.setFillColorRGB(0,0,0)
   if kind=='health':document.drawString(36,715,f'2026{month:02d}')
   elif kind=='pension':document.drawString(36,715,f'2026년 {month}월분')
   else:
    for text,x in [('부과년도:',36),('2026년',110),('부과월:',240),(f'{month}월',310)]:document.drawString(x,715,text)
   columns=[36,220,390,560] if kind in ('health','pension') else [36,220,560]
   document.setStrokeColorRGB(.3,.4,.5);document.setLineWidth(.7)
   for x in columns:document.line(x,535,x,680)
   for y in [680,645,535]:document.line(36,y,560,y)
   document.drawString(58,659,'근로자명' if kind in ('employment','accident') else '성명');document.drawString(58,610,person['documentName'])
   if kind=='health':
    document.drawString(240,659,'구분');document.drawString(410,659,'고지보험료')
    for label,amount,y in [('건강보험',35450+index*2500,610),('장기요양',4590+index*300,585)]:document.drawString(240,y,label);document.drawString(420,y,f'{amount:,}')
   elif kind=='pension':
    document.drawString(232,659,'본인기여금(원)');document.drawString(400,659,'사용자부담금(원)');document.drawString(250,610,f'{45000+index*3500:,}');document.drawString(420,610,f'{45000+index*3500:,}')
   else:
    document.drawString(340,659,'보험료합계');values=[9000+index*500,9000+index*500,2500+index*200,20500+index*1200] if kind=='employment' else [9000+index*550]
    for n,value in enumerate(values):document.drawString(365,615-n*21,f'{value:,}')
   document.setFont('DemoKorean',10);document.setFillColorRGB(.3,.4,.5);document.drawString(36,485,'BINDER 데모 체험용 문서입니다.');document.drawString(36,466,'표시된 이름과 금액은 예시이며 실제 고지서가 아닙니다.');document.showPage()
  document.save();files.append({'file':name,'sha256':hashlib.sha256((destination/name).read_bytes()).hexdigest(),'month':f'2026-{month:02d}','type':kind})
catalog_bytes=(json.dumps({'schemaVersion':1,'files':files},ensure_ascii=False,separators=(',',':'))+'\n').encode();(destination/'catalog.json').write_bytes(catalog_bytes)
review={'schemaVersion':1,'catalogSha256':hashlib.sha256(catalog_bytes).hexdigest(),'files':files,'provenance':'Generated demo examples only; no company originals, identifiers or attachments used.'}
(root/'config/demo-documents.json').write_text(json.dumps(review,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'generated':len(files),'peoplePerFile':len(people),'catalogSha256':review['catalogSha256'],'companyFilesRead':False,'totalBytes':sum((destination/f['file']).stat().st_size for f in files)}))
