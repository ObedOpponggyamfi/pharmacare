import sys; from PIL import Image
fs=sys.argv[2:]; ims=[Image.open(f'test/{f}.png').convert('RGB') for f in fs]; ims=[i.resize((393,851)) for i in ims]
o=Image.new('RGB',(400*len(ims),851),'#888'); [o.paste(i,(400*k,0)) for k,i in enumerate(ims)]; o.save(sys.argv[1])
