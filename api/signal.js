export const config = { regions: ["bom1"], maxDuration: 60 };

const TF = [
  ["1m","Min1"],["5m","Min5"],["15m","Min15"],["1h","Min60"],
  ["4h","Hour4"],["1D","Day1"],["1W","Week1"],["1M","Month1"]
];
const NEXT = { "1m":"5m", "5m":"15m", "15m":"1h", "1h":"4h", "4h":"1D" };
globalThis.__sent = globalThis.__sent || {};

async function getJSON(url) {
  const r = await fetch(url, { headers: { "user-agent":"Mozilla/5.0", "accept":"application/json" } });
  if (!r.ok) throw new Error(r.status);
  return r.json();
}
async function candles(s, interval) {
  try {
    const j = await getJSON("https://contract.mexc.com/api/v1/contract/kline/" + s + "?interval=" + interval);
    const d = j.data; if (!d || !d.close || d.close.length < 60) return null;
    return {
      o:d.open.slice(-120).map(Number), c:d.close.slice(-120).map(Number),
      h:d.high.slice(-120).map(Number), l:d.low.slice(-120).map(Number),
      v:d.vol.slice(-120).map(Number)
    };
  } catch(e) { return null; }
}
function ema(v,p){ const k=2/(p+1); let e=v[0]; for(let i=1;i<v.length;i++) e=v[i]*k+e*(1-k); return e; }
function rsi(v,p){ p=p||14; let g=0,l=0;
  for(let i=v.length-p;i<v.length;i++){ const d=v[i]-v[i-1]; if(d>0)g+=d; else l-=d; }
  return l===0?100:100-100/(1+g/l);
}
function swings(c){
  const hi=[], lo=[];
  for(let i=2;i<c.h.length-2;i++){
    if(c.h[i]>c.h[i-1]&&c.h[i]>c.h[i-2]&&c.h[i]>=c.h[i+1]&&c.h[i]>=c.h[i+2]) hi.push({i,p:c.h[i]});
    if(c.l[i]<c.l[i-1]&&c.l[i]<c.l[i-2]&&c.l[i]<=c.l[i+1]&&c.l[i]<=c.l[i+2]) lo.push({i,p:c.l[i]});
  }
  return { hi:hi.slice(-4), lo:lo.slice(-4) };
}
function structure(c){
  if(!c) return { dir:0, bos:0, choch:0, sup:0, res:0 };
  const s = swings(c), price = c.c[c.c.length-1];
  const lastHi = s.hi[s.hi.length-1], prevHi = s.hi[s.hi.length-2];
  const lastLo = s.lo[s.lo.length-1], prevLo = s.lo[s.lo.length-2];
  let dir = 0;
  if(lastHi&&prevHi&&lastLo&&prevLo){
    if(lastHi.p>prevHi.p && lastLo.p>prevLo.p) dir = 1;       // HH + HL
    if(lastHi.p<prevHi.p && lastLo.p<prevLo.p) dir = -1;      // LH + LL
  }
  if(dir===0){ const e20=ema(c.c,20), e50=ema(c.c,50);
    if(price>e20&&e20>e50) dir=1; if(price<e20&&e20<e50) dir=-1; }
  // تازہ break: آخری بند candle نے پچھلا swing توڑا ہو، زیادہ دور نہ نکل گئی ہو
  let bos=0, choch=0;
  const atr = c.h.slice(-15).reduce((a,_,i)=>a+(c.h[c.h.length-15+i]-c.l[c.l.length-15+i]),0)/15;
  if(lastHi && price>lastHi.p && price<lastHi.p+atr*1.2){ if(dir===-1) choch=1; else bos=1; }
  if(lastLo && price<lastLo.p && price>lastLo.p-atr*1.2){ if(dir===1) choch=-1; else bos=-1; }
  return { dir, bos, choch,
    res:lastHi?lastHi.p:Math.max(...c.h.slice(-30)),
    sup:lastLo?lastLo.p:Math.min(...c.l.slice(-30)) };
}

export default async function handler(req,res){
  let log="";
  try{
    const btc4 = await candles("BTC_USDT","Hour4");
    const btc15 = await candles("BTC_USDT","Min15");
    const btcDir = structure(btc4).dir;
    const btcRsi = rsi(btc15.c);
    log += "BTC Dir:"+btcDir+" RSI:"+btcRsi.toFixed(1)+"\n";

    let news="";
    try{ news=(await (await fetch("https://cointelegraph.com/rss",{headers:{"user-agent":"Mozilla/5.0"}})).text()).toLowerCase(); }catch(e){}

    const tick = await getJSON("https://contract.mexc.com/api/v1/contract/ticker");
    let all = tick.data.filter(x=>x.symbol.endsWith("_USDT") && Number(x.amount24)>3000000);
    const byVol = [...all].sort((a,b)=>Number(b.amount24)-Number(a.amount24)).slice(0,35);
    const movers = all.filter(x=>Math.abs(Number(x.riseFallRate)*100)>=5)
                      .sort((a,b)=>Math.abs(b.riseFallRate)-Math.abs(a.riseFallRate)).slice(0,25);
    const seen={}, coins=[];
    for(const x of [...movers,...byVol]) if(!seen[x.symbol]){ seen[x.symbol]=1; coins.push(x); }
    log += "Scanning:"+coins.length+" coins\n";

    let best=null;
    for(let i=0;i<coins.length;i+=8){
      const batch = coins.slice(i,i+8);
      const results = await Promise.all(batch.map(async coin=>{
        try{
          const name = coin.symbol.replace("_USDT","");
          // پہلے چھوٹے timeframe، break ملے تبھی بڑے دیکھو
          const small = await Promise.all([candles(coin.symbol,"Min5"),candles(coin.symbol,"Min15"),candles(coin.symbol,"Min60")]);
          const st5=structure(small[0]), st15=structure(small[1]), st1h=structure(small[2]);
          let trig=null, dir=0;
          if(st5.bos||st5.choch){ trig="5m"; dir=st5.bos||st5.choch; }
          if(st15.bos||st15.choch){ trig="15m"; dir=st15.bos||st15.choch; }
          if(!trig) return null;
          const big = await Promise.all([candles(coin.symbol,"Hour4"),candles(coin.symbol,"Day1"),candles(coin.symbol,"Week1"),candles(coin.symbol,"Month1"),candles(coin.symbol,"Min1")]);
          const sts = { "1m":structure(big[4]), "5m":st5, "15m":st15, "1h":st1h,
                        "4h":structure(big[0]), "1D":structure(big[1]), "1W":structure(big[2]), "1M":structure(big[3]) };
          const m15=small[1], price=m15.c[m15.c.length-1], r15=rsi(m15.c);
          if(dir===1 && r15>72) return null;   // دیر ہو چکی
          if(dir===-1 && r15<28) return null;
          if(dir===1 && btcDir===-1 && btcRsi<45) return null;
          if(dir===-1 && btcDir===1 && btcRsi>55) return null;

          let score=30; // BOS/CHOCH
          if((trig==="5m"&&st5.choch)||(trig==="15m"&&st15.choch)) score+=8;
          for(const t of ["1h","4h","1D","1W","1M"]){
            if(sts[t].dir===dir) score+= t==="4h"||t==="1D" ? 10 : 6;
            else if(sts[t].dir===-dir) score-=8;
          }
          if(btcDir===dir) score+=12; else if(btcDir===0) score+=5;
          if(dir===1&&r15>48&&r15<68) score+=8;
          if(dir===-1&&r15<52&&r15>32) score+=8;
          const avgV=m15.v.slice(-21,-1).reduce((a,b)=>a+b,0)/20;
          const volR=avgV?m15.v[m15.v.length-1]/avgV:0;
          if(volR>1.5)score+=10; else if(volR>1.1)score+=5;
          const chg24=Number(coin.riseFallRate)*100;
          if(Math.abs(chg24)>=5 && Math.sign(chg24)===dir) score+=5;
          let newsLine="No major news";
          if(news.includes(name.toLowerCase())){
            const good=["surge","rally","bullish","partnership","approval","launch"].filter(w=>news.includes(w)).length;
            const bad=["hack","crash","bearish","lawsuit","ban","exploit"].filter(w=>news.includes(w)).length;
            if((dir===1&&good>bad)||(dir===-1&&bad>good)){score+=5;newsLine="News in favour";}
            if((dir===1&&bad>good)||(dir===-1&&good>bad)){score-=12;newsLine="News against";}
          }
          const key=name+(dir===1?"L":"S"), now=Date.now();
          if(globalThis.__sent[key] && now-globalThis.__sent[key]<4*60*60*1000) return null;
          return { name, dir, trig, price, r15, volR, score, newsLine, chg24,
                   sup:sts["1h"].sup, res:sts["1h"].res,
                   map:TF.map(t=>t[0]+":"+(sts[t[0]].dir===1?"🟢":sts[t[0]].dir===-1?"🔴":"⚪")).join(" ") };
        }catch(e){ return null; }
      }));
      for(const r of results) if(r){
        log+=r.name+" "+r.trig+" Score:"+r.score+"\n";
        if(r.score>=65 && (!best||r.score>best.score)) best=r;
      }
    }

    if(!best) return res.status(200).send(log+"No Strong SMC Signal - Skip");
    globalThis.__sent[best.name+(best.dir===1?"L":"S")]=Date.now();
    const side=best.dir===1?"LONG":"SHORT", mark=best.dir===1?"🟢🚀":"🔴📉";
    const text=
      "⭐⭐⭐ SMC Signal ⭐⭐⭐\n"+mark+" $"+best.name+" "+side+" "+mark+"\n\n"+
      "💰 Price: "+best.price+"\n"+
      "⚡ Break: "+best.trig+" BOS/CHOCH → "+NEXT[best.trig]+" Signal\n"+
      "🧭 Structure: "+best.map+"\n"+
      "🌍 BTC: "+(btcDir===1?"Bullish":btcDir===-1?"Bearish":"Neutral")+"\n"+
      "🛡️ Support: "+best.sup+"\n🧱 Resistance: "+best.res+"\n"+
      "⏰ 15m RSI: "+best.r15.toFixed(1)+"\n📊 Volume: "+best.volR.toFixed(2)+"x\n"+
      "📈 24H: "+best.chg24.toFixed(2)+"%\n📰 News: "+best.newsLine+"\n"+
      "🎯 Score: "+best.score+"/100\n"+
      "🖼️ Chart: https://www.tradingview.com/chart/?symbol=BINANCE:"+best.name+"USDT.P\n\n"+
      "DYOR, not financial advice.";

    const post=await fetch("https://www.binance.com/bapi/composite/v1/public/pgc/openApi/content/add",{
      method:"POST",
      headers:{ "Content-Type":"application/json","X-Square-OpenAPI-Key":process.env.BINANCE_KEY,"clienttype":"binanceSkill" },
      body:JSON.stringify({ bodyTextOnly:text })
    });
    return res.status(200).send(log+"Square Status:"+post.status+"\n"+text);
  }catch(e){ return res.status(200).send(log+"Error "+e.message); }
}
