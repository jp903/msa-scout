# Rebuild data/restricted/naic_dwelling_2023.json from the public NAIC PDF (needs poppler pdftotext).
import re,json,subprocess,urllib.request,sys,os
URL="https://content.naic.org/sites/default/files/publication-hmr-zu-homeowners-report.pdf"
pdf="/tmp/naic2023.pdf"
if not os.path.exists(pdf):
    req=urllib.request.Request(URL,headers={"User-Agent":"Mozilla/5.0"}); open(pdf,"wb").write(urllib.request.urlopen(req).read())
L=subprocess.run(["pdftotext","-layout",pdf,"-"],capture_output=True,text=True).stdout.split("\n")
ranges=["<150K","150-199.9K","200-224.9K","225-249.9K","250-274.9K","275-299.9K","300-324.9K","325-349.9K","350-399.9K","400-449.9K","450-499.9K","500-599.9K","600-699.9K","700-999.9K","1M+","Total"]
res={};i=0
while i<len(L)-3:
    if '2023 Average Premium by Amount of Insurance' in L[i] and 'Dwelling Fire and Homeowners Owner-Occupied' in L[i+1]:
        st=L[i+2].strip(); j=i+3
        while j<i+15 and not ('DW' in L[j] and 'HO-3' in L[j]): j+=1
        if j>=i+15: i+=1; continue
        h=L[j]; hp={c:h.index(c)+len(c) for c in ['DW','HO-1','HO-2','HO-3']}
        avgs=[];k=j+1
        while len(avgs)<16 and k<len(L):
            if re.match(r'\s+Average',L[k]):
                row={}
                for m in re.finditer(r'\$[\d,]+|N/A',L[k]):
                    c=min(hp,key=lambda c:abs(hp[c]+6-m.end()))
                    v=m.group(); row[c]=int(v[1:].replace(',','')) if v.startswith('$') else None
                avgs.append(row)
            k+=1
        res[st]={ranges[n]:{'DW':a.get('DW'),'HO3':a.get('HO-3')} for n,a in enumerate(avgs)}
        i=k
    else: i+=1
json.dump(res,sys.stdout,indent=1)
