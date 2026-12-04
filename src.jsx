import React, {useEffect, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import Chart from 'chart.js/auto';
import './style.css';

const categories = ['食費','日用品','外食','交通','その他'];
const colors = ['#166859','#dba94d','#657fbe','#af6884','#778b8c'];
const currency = new Intl.NumberFormat('ja-JP', {style:'currency',currency:'JPY'});
const key = 'receipt-budget.v1';
const sample = {date:'2026-12-03', time:'18:30', total:780, items:[
  {name:'食パン',amount:180,category:'食費'},
  {name:'牛乳',amount:220,category:'食費'},
  {name:'台所用洗剤',amount:380,category:'日用品'}
]};

function Graph({type, totals, label}) {
  const canvas = useRef(null);
  useEffect(() => {
    const chart = new Chart(canvas.current, {
      type, data:{labels:Object.keys(totals), datasets:[{
        label:'支出（円）', data:Object.values(totals), backgroundColor:type === 'pie' ? colors : colors[0]
      }]},
      options:{responsive:true, maintainAspectRatio:false, plugins:{legend:{display:type === 'pie',position:'bottom'}}}
    });
    return () => chart.destroy();
  }, [type,totals]);
  return <div className="graph"><canvas ref={canvas} role="img" aria-label={label}>
    {Object.entries(totals).map(([name,value]) => name + ' ' + currency.format(value)).join('、')}
  </canvas></div>;
}

function App() {
  const [records,setRecords] = useState(() => {
    try { return JSON.parse(localStorage.getItem(key) || '[]'); } catch { return []; }
  });
  const [draft,setDraft] = useState(null);
  const [file,setFile] = useState(null);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const [confirmed,setConfirmed] = useState(false);

  const byCategory = {};
  const byMonth = {};
  for (const record of records) {
    const month = record.date.slice(0,7);
    byMonth[month] = (byMonth[month] || 0) + record.total;
    for (const item of record.items) {
      const category = categories.includes(item.category) ? item.category : 'その他';
      byCategory[category] = (byCategory[category] || 0) + item.amount;
    }
  }
  const duplicate = draft && records.some(row => row.date === draft.date && row.time === draft.time && row.total === Number(draft.total));
  const negative = draft?.items.some(item => Number(item.amount) < 0);
  const subtotal = draft?.items.reduce((sum,item) => sum + Number(item.amount || 0),0);

  function loadDraft(record) {
    setConfirmed(false);
    setMessage('');
    setDraft({date:record.date ?? '', time:record.time ?? '', total:record.total ?? '',
      items:record.items.map(item => ({
        name:item?.name ?? '', amount:item?.amount ?? '', category:categories.includes(item?.category) ? item.category : 'その他'
      }))});
  }

  async function recognize() {
    if (!file) return;
    if (file.size > 5_000_000 || !['image/jpeg','image/png','image/webp'].includes(file.type)) {
      setMessage('JPEG、PNG、WebPの画像を5 MB以内で選んでください。');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      const data = await new Promise((resolve,reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const response = await fetch('/api/receipt', {method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({mediaType:file.type,data})});
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      loadDraft(result);
    } catch (error) {
      setMessage(error.message || '画像を読み取れませんでした。');
    } finally {
      setBusy(false);
    }
  }

  function changeField(field,value) {
    setConfirmed(false);
    setDraft(previous => ({...previous,[field]:value}));
  }

  function changeItem(index,field,value) {
    changeField('items',draft.items.map((item,i) => i === index ? {...item,[field]:value} : item));
  }

  function save(event) {
    event.preventDefault();
    if (duplicate && !confirmed) return;
    if (draft.items.some(item => !item.name.trim())) {
      setMessage('商品名を確認してください。');
      return;
    }
    const record = {...draft,total:Number(draft.total),id:crypto.randomUUID(),
      items:draft.items.map(item => ({...item,name:item.name.trim(),amount:Number(item.amount)}))};
    const next = [record,...records];
    try {
      localStorage.setItem(key,JSON.stringify(next));
      setRecords(next);
      setDraft(null);
      setMessage('レシートを登録しました。');
    } catch {
      setMessage('ブラウザに保存できませんでした。');
    }
  }

  return <>
    <header><div><span className="brand">家計管理</span><h1>レシート家計簿</h1></div>
      <div className="metric"><span>登録済みの支出</span><strong>{currency.format(records.reduce((sum,row)=>sum+row.total,0))}</strong></div>
    </header>
    <main>
      <section><h2>レシートを追加</h2>
        <label htmlFor="receipt">画像を選択 <small>JPEG・PNG・WebP、5 MBまで</small></label>
        <input id="receipt" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={event=>setFile(event.target.files[0])}/>
        <p className="muted">「画像を読み取る」を押すと、選択した画像をClaude APIに送信します。</p>
        <div className="actions"><button type="button" disabled={!file || busy} onClick={recognize}>{busy?'読み取り中…':'画像を読み取る'}</button>
        <button className="secondary" type="button" disabled={busy} onClick={()=>loadDraft(sample)}>架空のサンプルを試す</button></div>
        {message && <p role="status">{message}</p>}
      </section>
      {draft && <section><h2>読み取り結果を確認</h2><form onSubmit={save}>
        <div className="fields">
          <label>購入日<input type="date" required value={draft.date} onChange={e=>changeField('date',e.target.value)}/></label>
          <label>購入時刻<input type="time" value={draft.time} onChange={e=>changeField('time',e.target.value)}/></label>
          <label>支払総額（円）<input type="number" required min="0" step="1" value={draft.total} onChange={e=>changeField('total',e.target.value)}/></label>
        </div>
        {draft.items.map((item,index)=><div className="fields" key={index}>
          <label>商品名<input required value={item.name} onChange={e=>changeItem(index,'name',e.target.value)}/></label>
          <label>金額（円）<input type="number" required step="1" value={item.amount} onChange={e=>changeItem(index,'amount',e.target.value)}/></label>
          <label>カテゴリ<select value={item.category} onChange={e=>changeItem(index,'category',e.target.value)}>{categories.map(category=><option key={category}>{category}</option>)}</select></label>
        </div>)}
        {negative && <p className="warning">負の金額があります。値引きか誤読み取りかを確認してください。</p>}
        {draft.total !== '' && subtotal !== Number(draft.total) && <p className="warning">明細合計と支払総額が異なります。税や値引きも確認してください。</p>}
        {duplicate && <label className="warning"><input type="checkbox" checked={confirmed} onChange={event=>setConfirmed(event.target.checked)}/> 同じ日時と支払総額の記録があります。別のレシートとして登録する</label>}
        <div className="actions"><button disabled={duplicate&&!confirmed}>登録する</button><button type="button" className="secondary" onClick={()=>setDraft(null)}>取り消す</button></div>
      </form></section>}
      <div className="charts">
        <section><h2>カテゴリ別の明細金額</h2>{Object.values(byCategory).some(value=>value>0)
          ? <Graph type="pie" totals={Object.fromEntries(categories.map(category=>[category,Math.max(0,byCategory[category]||0)]))} label="カテゴリ別の明細金額の円グラフ"/>
          : <p className="muted">正の明細金額があるカテゴリを表示します。</p>}
          {Object.values(byCategory).some(value=>value<0) && <p className="muted">差し引きが負のカテゴリは円グラフでは0として表示します。</p>}
        </section>
        <section><h2>月別の支払総額</h2>{records.length
          ? <Graph type="bar" totals={Object.fromEntries(Object.entries(byMonth).sort())} label="月別の支払総額の棒グラフ"/>
          : <p className="muted">レシートを登録するとグラフが表示されます。</p>}</section>
      </div>
      <section><h2>登録した明細 <small>{records.length}件のレシート</small></h2>
        {records.length ? <div className="table"><table><thead><tr><th>購入日</th><th>商品名</th><th>カテゴリ</th><th>金額</th></tr></thead>
          <tbody>{records.flatMap(record=>record.items.map((item,index)=><tr key={record.id+'-'+index}>
            <td>{record.date}</td><td>{item.name}</td><td>{item.category}</td><td>{currency.format(item.amount)}</td>
          </tr>))}</tbody></table></div> : <p className="muted">登録済みのレシートはありません。</p>}
      </section>
    </main>
  </>;
}

createRoot(document.getElementById('root')).render(<App/>);
