import { ChangeEvent, useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { supabase } from './supabase';

type CustomerRow = {
  id:number;
  customer_name:string;
  phone_last6:string;
  source:string;
  need:string|null;
  status:string;
  created_at:string;
  updated_at:string;
  responsible_owner:string|null;
};

type ColdPoolRow = { lead_id:number; customer_name:string; phone_last6:string; source:string; address:string|null; need:string|null; status:string; created_at:string; assignment_id:number|null; assignee_user_id:string|null; assignee_name:string|null; assignee_department:string|null; assigned_at:string|null; assigned_by:string|null; assigned_by_name:string|null; batch_name:string|null; original_filename:string|null; batch_id:number; source_row_number:number|null };
type ColdBatch = { batch_id:number; batch_name:string|null; original_filename:string; total_count:number; assigned_count:number; unassigned_count:number; imported_at:string; imported_by:string; imported_by_name:string|null };
type Telesale = { id:string; full_name:string; department_id:number; department_name:string };
type ParsedRow = Record<string,string>;
type Mapping = { customer_name:string; phone:string; address:string; email:string; date_of_birth:string; company:string; job_title:string };
type CheckedRow = { row_number:number; raw_data:ParsedRow; customer_name:string; phone:string; address:string; email:string; date_of_birth:string; company:string; job_title:string; need:string; note:string; source_detail:string; row_status:'valid_new'|'duplicate'|'invalid'; matched_lead_id:number|null; error_message:string|null; phone_last6:string };

const emptyMapping:Mapping={customer_name:'',phone:'',address:'',email:'',date_of_birth:'',company:'',job_title:''};
const fieldLabels:Record<keyof Mapping,string>={customer_name:'Tên khách hàng',phone:'Số điện thoại',address:'Địa chỉ / Khu vực',email:'Email',date_of_birth:'Ngày sinh',company:'Công ty',job_title:'Chức vụ'};

function normalizeCell(value:unknown){return String(value??'').trim();}
function normalizeVietnamPhone(value:unknown){
  let digits=normalizeCell(value).replace(/\D/g,'');
  if(digits.startsWith('84')&&digits.length===11)digits='0'+digits.slice(2);
  else if(digits.length===9&&/^[35789]/.test(digits))digits='0'+digits;
  return digits;
}
function normalizedHeader(value:unknown){return normalizeCell(value).toLocaleLowerCase('vi-VN').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();}
function guessColumn(headers:string[],patterns:string[]){
  const normalizedPatterns=patterns.map(normalizedHeader);
  return headers.find(header=>{const value=normalizedHeader(header);return normalizedPatterns.some(pattern=>value===pattern||value.includes(pattern));})||'';
}
const headerSignals={
  phone:['số điện thoại','sđt','sdt','điện thoại','phone','phone number','mobile','mobile phone'],
  name:['tên khách hàng','họ tên','họ và tên','tên','customer name','full name','name'],
  address:['địa chỉ','địa chỉ / khu vực','khu vực','address'],
  email:['email','e-mail','mail'],
  birthday:['ngày sinh','birthday','date of birth','dob'],
  company:['công ty','company','company name'],
  job:['chức vụ','job title','position','title'],
  helper:['stt','no','no.','f.name','l.name'],
};
function headerScore(row:unknown[]){
  const cells=row.map(normalizedHeader).filter(Boolean);
  if(cells.length<2)return 0;
  const matches=(patterns:string[])=>cells.filter(cell=>patterns.map(normalizedHeader).some(pattern=>cell===pattern)).length;
  const phone=matches(headerSignals.phone),name=matches(headerSignals.name);
  return phone*8+name*6+matches(headerSignals.address)*3+matches(headerSignals.email)*3+matches(headerSignals.birthday)*3+matches(headerSignals.company)*3+matches(headerSignals.job)*3+matches(headerSignals.helper)+Math.min(cells.length,8)*0.25;
}
function detectHeaderRow(rows:unknown[][]){
  let bestIndex=-1,bestScore=0;
  rows.slice(0,30).forEach((row,index)=>{const score=headerScore(row);if(score>bestScore){bestScore=score;bestIndex=index;}});
  return bestScore>=8?bestIndex:-1;
}
function uniqueHeaders(row:unknown[]){
  const used=new Map<string,number>();
  return row.map((cell,index)=>{const base=normalizeCell(cell);if(!base)return `__EMPTY_${index}`;const count=used.get(base)||0;used.set(base,count+1);return count?`${base}_${count}`:base;});
}
function parseRowsFromHeader(rows:unknown[][],headerIndex:number){
  const allHeaders=uniqueHeaders(rows[headerIndex]||[]);
  const usefulHeaders=allHeaders.filter(header=>!header.startsWith('__EMPTY_'));
  const parsed=rows.slice(headerIndex+1).filter(row=>row.some(cell=>normalizeCell(cell))).map(row=>Object.fromEntries(allHeaders.map((header,index)=>[header,normalizeCell(row[index])])));
  return {parsed,headers:usefulHeaders};
}
function autoMapping(cols:string[]):Mapping{return {
  customer_name:guessColumn(cols,['tên khách hàng','họ và tên','họ tên','customer name','full name','tên','name']),
  phone:guessColumn(cols,headerSignals.phone),
  address:guessColumn(cols,headerSignals.address),
  email:guessColumn(cols,headerSignals.email),
  date_of_birth:guessColumn(cols,headerSignals.birthday),
  company:guessColumn(cols,['company name','công ty','company']),
  job_title:guessColumn(cols,['job title','chức vụ','position','title']),
};}
function normalizeOptionalDate(value:unknown){
  const raw=normalizeCell(value);if(!raw)return '';
  const iso=raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);if(iso){const y=Number(iso[1]),m=Number(iso[2]),d=Number(iso[3]);const dt=new Date(Date.UTC(y,m-1,d));return dt.getUTCFullYear()===y&&dt.getUTCMonth()===m-1&&dt.getUTCDate()===d?`${iso[1]}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`:'';}
  const vi=raw.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);if(vi){const d=Number(vi[1]),m=Number(vi[2]),y=Number(vi[3]);const dt=new Date(Date.UTC(y,m-1,d));return dt.getUTCFullYear()===y&&dt.getUTCMonth()===m-1&&dt.getUTCDate()===d?`${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`:'';}
  if(/^\d+(\.\d+)?$/.test(raw)){const parsed=XLSX.SSF.parse_date_code(Number(raw));if(parsed?.y&&parsed?.m&&parsed?.d)return `${parsed.y}-${String(parsed.m).padStart(2,'0')}-${String(parsed.d).padStart(2,'0')}`;}
  return '';
}

export default function ColdDataWarehouse({canImport,canManage,onImported}:{canImport:boolean;canManage:boolean;onImported:()=>Promise<void>}) {
  const [wizard,setWizard]=useState(false);
  const [step,setStep]=useState(1);
  const [fileName,setFileName]=useState('');
  const [batchName,setBatchName]=useState('');
  const [selectedBatch,setSelectedBatch]=useState<ColdBatch|null>(null);
  const [detailOpen,setDetailOpen]=useState(false);
  const [parsed,setParsed]=useState<ParsedRow[]>([]);
  const [headers,setHeaders]=useState<string[]>([]);
  const [mapping,setMapping]=useState<Mapping>(emptyMapping);
  const [excelRows,setExcelRows]=useState<unknown[][]>([]);
  const [headerRowIndex,setHeaderRowIndex]=useState(0);
  const [isExcel,setIsExcel]=useState(false);
  const [checked,setChecked]=useState<CheckedRow[]>([]);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [result,setResult]=useState<{created_count:number;duplicate_count:number;error_count:number}|null>(null);
  const [batches,setBatches]=useState<ColdBatch[]>([]);
  const [coldRows,setColdRows]=useState<ColdPoolRow[]>([]);
  const [distributionOpen,setDistributionOpen]=useState(false);
  const [telesales,setTelesales]=useState<Telesale[]>([]);
  const [chosenUsers,setChosenUsers]=useState<string[]>([]);
  const [quantities,setQuantities]=useState<Record<string,number>>({});
  const [takeMethod,setTakeMethod]=useState<'sequential'|'random'>('sequential');
  const [assigning,setAssigning]=useState(false);
  const visibleColdRows=useMemo(()=>selectedBatch?coldRows.filter(row=>row.batch_id===selectedBatch.batch_id):[],[coldRows,selectedBatch]);
  const unassigned=useMemo(()=>visibleColdRows.filter(row=>!row.assignment_id),[visibleColdRows]);
  const assignedCount=visibleColdRows.length-unassigned.length;
  const activeBatchId=selectedBatch?.batch_id||null;
  const totalColdData=useMemo(()=>batches.reduce((sum,batch)=>sum+batch.total_count,0),[batches]);
  const totalAssigned=useMemo(()=>batches.reduce((sum,batch)=>sum+batch.assigned_count,0),[batches]);
  const totalUnassigned=useMemo(()=>batches.reduce((sum,batch)=>sum+batch.unassigned_count,0),[batches]);

  async function loadBatches(){
    if(!canManage)return;
    const {data,error}=await supabase.rpc('get_cold_data_batches');
    if(error){setMessage(`Không tải được danh sách lô Data: ${error.message}`);return;}
    setBatches((data||[]).map((row:any)=>({...row,total_count:Number(row.total_count),assigned_count:Number(row.assigned_count),unassigned_count:Number(row.unassigned_count)})) as ColdBatch[]);
  }
  async function loadColdPool(batch:ColdBatch){
    const {data,error}=await supabase.rpc('get_cold_data_pool');
    if(error){setMessage(`Không tải được chi tiết lô Data: ${error.message}`);return false;}
    setColdRows(((data||[]) as ColdPoolRow[]).filter(row=>row.batch_id===batch.batch_id));return true;
  }
  useEffect(()=>{void loadBatches();},[canManage]);
  useEffect(()=>{if(!canManage)return;const refresh=()=>void loadBatches();window.addEventListener('focus',refresh);window.addEventListener('assigned-data-updated',refresh);return()=>{window.removeEventListener('focus',refresh);window.removeEventListener('assigned-data-updated',refresh);};},[canManage]);

  async function openDistribution(batch?:ColdBatch){
    const target=batch||selectedBatch;
    if(!canManage||!target||target.unassigned_count===0)return;
    setSelectedBatch(target);
    if(!(await loadColdPool(target)))return;
    const {data,error}=await supabase.rpc('get_active_telesales');
    if(error){setMessage('Không tải được danh sách nhân sự Khối Kinh doanh đang hoạt động.');return;}
    setTelesales((data||[]) as Telesale[]);setChosenUsers([]);setQuantities({});setTakeMethod('sequential');setDistributionOpen(true);
  }
  const allocated=chosenUsers.reduce((sum,id)=>sum+Math.max(0,Number(quantities[id]||0)),0);
  const currentUnassigned=selectedBatch?.unassigned_count??unassigned.length;
  async function confirmDistribution(){
    if(!activeBatchId||allocated>currentUnassigned||allocated===0)return;
    const allocations=chosenUsers.map(id=>({assignee_user_id:id,quantity:Math.max(0,Number(quantities[id]||0))})).filter(item=>item.quantity>0);
    setAssigning(true);
    const {error}=await supabase.rpc('assign_cold_data_by_batch',{p_batch_id:activeBatchId,p_allocations:allocations,p_method:takeMethod});
    setAssigning(false);
    if(error){setMessage(error.message.includes('quantity_exceeds_available')?'Số Data chưa phân đã thay đổi. Hãy tải lại và thử lại.':`Không thể phân Data. Backend: ${error.message}`);return;}
    setDistributionOpen(false);setMessage(`Đã phân thành công ${allocated} Data. Phần còn lại của lô vẫn ở trạng thái Chưa phân.`);await loadBatches();await onImported();
  }
  const reset=()=>{setWizard(false);setStep(1);setFileName('');setBatchName('');setParsed([]);setHeaders([]);setMapping(emptyMapping);setExcelRows([]);setHeaderRowIndex(0);setIsExcel(false);setChecked([]);setBusy(false);setMessage('');setResult(null);};
  function applyExcelHeader(rows:unknown[][],index:number){
    const result=parseRowsFromHeader(rows,index);
    setHeaderRowIndex(index);setParsed(result.parsed);setHeaders(result.headers);setMapping(autoMapping(result.headers));setMessage('');
  }

  async function chooseFile(event:ChangeEvent<HTMLInputElement>){
    const file=event.target.files?.[0];
    if(!file)return;
    setMessage('');
    try{
      const data=await file.arrayBuffer();
      const workbook=XLSX.read(data,{type:'array'});
      const sheet=workbook.Sheets[workbook.SheetNames[0]];
      const excel=/\.xls(x)?$/i.test(file.name);
      setFileName(file.name);setBatchName(file.name.replace(/\.(xlsx|xls|csv)$/i,''));setIsExcel(excel);
      if(excel){
        // Đọc worksheet dạng ma trận trước để title/merged/blank rows không bị SheetJS mặc định coi là header.
        const matrix=XLSX.utils.sheet_to_json<unknown[]>(sheet,{header:1,defval:'',raw:false,blankrows:true});
        if(!matrix.length){setMessage('File không có dòng dữ liệu để nhập.');return;}
        const detected=detectHeaderRow(matrix);
        setExcelRows(matrix);
        if(detected<0){
          const fallback=Math.max(0,matrix.findIndex(row=>row.filter(cell=>normalizeCell(cell)).length>=2));
          applyExcelHeader(matrix,fallback);
          setMessage('Chưa xác định chắc chắn dòng tiêu đề. Hãy chọn đúng “Dòng tiêu đề” trước khi ghép cột.');
        }else applyExcelHeader(matrix,detected);
      }else{
        // CSV giữ nguyên cơ chế header hiện tại.
        const raw=XLSX.utils.sheet_to_json<Record<string,unknown>>(sheet,{defval:'',raw:false});
        const normalized=raw.map(row=>Object.fromEntries(Object.entries(row).map(([key,value])=>[key,normalizeCell(value)])));
        if(!normalized.length){setMessage('File không có dòng dữ liệu để nhập.');return;}
        const cols=Array.from(new Set(normalized.flatMap(row=>Object.keys(row)))).filter(header=>!header.startsWith('__EMPTY'));
        setParsed(normalized);setHeaders(cols);setHeaderRowIndex(0);setMapping(autoMapping(cols));
      }
      setStep(2);
    }catch{
      setMessage('Không đọc được file. Hãy dùng Excel .xlsx/.xls hoặc CSV hợp lệ.');
    }
  }

  async function validateRows(){
    if(!mapping.phone){setMessage('Bắt buộc ghép cột Số điện thoại trước khi kiểm tra.');return;}
    setBusy(true);setMessage(`Đang kiểm tra dữ liệu · 0/${parsed.length}`);
    const results:CheckedRow[]=[];
    for(let index=0;index<parsed.length;index+=1){
      const row=parsed[index];
      const phoneRaw=normalizeCell(row[mapping.phone]);
      const phone=normalizeVietnamPhone(phoneRaw);
      if(!phone){results.push({row_number:index+(isExcel?headerRowIndex+2:2),raw_data:row,customer_name:mapping.customer_name?normalizeCell(row[mapping.customer_name]):'',phone:'',address:mapping.address?normalizeCell(row[mapping.address]):'',email:mapping.email?normalizeCell(row[mapping.email]):'',date_of_birth:mapping.date_of_birth?normalizeOptionalDate(row[mapping.date_of_birth]):'',company:mapping.company?normalizeCell(row[mapping.company]):'',job_title:mapping.job_title?normalizeCell(row[mapping.job_title]):'',need:'',note:'',source_detail:'',row_status:'invalid',matched_lead_id:null,error_message:'Thiếu số điện thoại',phone_last6:''});continue;}
      const {data,error}=await supabase.rpc('cold_data_phone_duplicate_status',{p_phone_full:phone});
      const status=error?'backend_error':String(data?.[0]?.status||'backend_error');
      results.push({
        row_number:index+(isExcel?headerRowIndex+2:2),raw_data:row,customer_name:mapping.customer_name?normalizeCell(row[mapping.customer_name]):'',
        phone,address:mapping.address?normalizeCell(row[mapping.address]):'',email:mapping.email?normalizeCell(row[mapping.email]):'',date_of_birth:mapping.date_of_birth?normalizeOptionalDate(row[mapping.date_of_birth]):'',company:mapping.company?normalizeCell(row[mapping.company]):'',job_title:mapping.job_title?normalizeCell(row[mapping.job_title]):'',need:'',
        note:'',source_detail:'',
        row_status:status==='new'?'valid_new':status==='existing_lead'?'duplicate':'invalid',
        matched_lead_id:data?.[0]?.lead_id??null,error_message:status==='backend_error'?'Không kiểm tra được số điện thoại':status==='existing_lead'?'Trùng khách hàng đã tồn tại':status==='missing_phone'?'Thiếu số điện thoại':status==='invalid_phone'?'Số điện thoại không hợp lệ':null,
        phone_last6:String(data?.[0]?.phone_last6||phone.replace(/\D/g,'').slice(-6)),
      });
      const processed=index+1;
      if(processed%200===0||processed===parsed.length){
        setMessage(`Đang kiểm tra dữ liệu · ${processed}/${parsed.length}`);
        await new Promise<void>(resolve=>window.requestAnimationFrame(()=>resolve()));
      }
    }
    setChecked(results);setBusy(false);setMessage('');setStep(3);
  }

  async function commitImport(){
    if(!canImport){setMessage('Tài khoản chưa có quyền nhập Data lạnh.');return;}
    if(checked.some(row=>row.error_message==='Không kiểm tra được số điện thoại')){setMessage('Có lỗi backend khi kiểm tra số điện thoại. Import đã bị chặn để tránh tạo khách trùng.');return;}
    const valid=checked.filter(row=>row.row_status==='valid_new');
    if(!valid.length){setMessage('Không có dòng Data mới hợp lệ để nhập.');return;}
    setBusy(true);setMessage('Đang chuẩn bị phiên nhập dữ liệu...');
    try{
      const {data:sessionData,error:sessionError}=await supabase.auth.getSession();
      const user=sessionData.session?.user;
      if(sessionError||!user){setMessage('Phiên đăng nhập không hợp lệ. Vui lòng tải lại trang trước khi thử lại.');return;}
      const {data:batch,error:batchError}=await supabase.from('lead_import_batches').insert({
        file_name:fileName,batch_name:batchName.trim()||fileName.replace(/\.(xlsx|xls|csv)$/i,''),imported_by:user.id,status:'staging',source_label:'cold_import',total_rows:checked.length,
        valid_rows:valid.length,duplicate_rows:checked.filter(row=>row.row_status==='duplicate').length,error_rows:checked.filter(row=>row.row_status==='invalid').length,
      }).select('id').single();
      if(batchError||!batch){setMessage(`Không tạo được phiên nhập Data lạnh${batchError?.message?`: ${batchError.message}`:''}. Chưa có khách hàng nào được tạo.`);return;}
      setMessage(`Đang lưu dữ liệu kiểm tra · Batch #${batch.id}...`);
      const payload=checked.map(row=>({
        batch_id:batch.id,row_number:row.row_number,raw_data:row.raw_data,phone_last6:/^[0-9]{6}$/.test(row.phone_last6)?row.phone_last6:null,matched_lead_id:row.matched_lead_id,
        row_status:row.row_status,error_message:row.error_message,mapped_customer_name:row.customer_name,mapped_phone:row.phone,
        mapped_address:row.address,mapped_email:row.email||null,mapped_date_of_birth:row.date_of_birth||null,mapped_company:row.company||null,mapped_job_title:row.job_title||null,mapped_need:row.need,mapped_note:row.note,mapped_source_detail:row.source_detail,
      }));
      const chunkSize=200;
      for(let offset=0;offset<payload.length;offset+=chunkSize){
        const {error:rowsError}=await supabase.from('lead_import_rows').insert(payload.slice(offset,offset+chunkSize));
        if(rowsError){
          await supabase.from('lead_import_batches').update({status:'cancelled'}).eq('id',batch.id);
          setMessage(`Batch #${batch.id} không lưu đủ dữ liệu kiểm tra: ${rowsError.message}. Batch đã được đánh dấu hủy; chưa chạy commit.`);return;
        }
        setMessage(`Đang lưu dữ liệu kiểm tra · Batch #${batch.id} · ${Math.min(offset+chunkSize,payload.length)}/${payload.length} dòng...`);
      }
      const {error:readyError}=await supabase.from('lead_import_batches').update({status:'preview_ready'}).eq('id',batch.id);
      if(readyError){setMessage(`Batch #${batch.id} đã lưu dữ liệu nhưng chưa thể chuyển sang trạng thái sẵn sàng: ${readyError.message}. Chưa chạy commit.`);return;}
      setMessage(`Đang tạo khách hàng từ Batch #${batch.id}...`);
      const {data:commit,error:commitError}=await supabase.rpc('commit_cold_import_batch',{p_batch_id:batch.id});
      if(commitError){
        const {data:state}=await supabase.from('lead_import_batches').select('status').eq('id',batch.id).maybeSingle();
        if(state?.status==='approved'){
          setMessage(`Batch #${batch.id} đã được database xác nhận thành công. Đang tải lại Kho Data lạnh...`);
        }else{
          setMessage(`Xác nhận Batch #${batch.id} thất bại: ${commitError.message}. Database chưa xác nhận batch; không tự động chạy lại.`);return;
        }
      }
      const summary=commit?.[0]||{created_count:valid.length,duplicate_count:duplicateCount,error_count:invalidCount};
      setResult({created_count:Number(summary.created_count||0),duplicate_count:Number(summary.duplicate_count||0),error_count:Number(summary.error_count||0)});
      await onImported();
      await loadBatches();
      setMessage('');setStep(5);
    }catch(error){
      setMessage(`Quá trình nhập bị gián đoạn trước khi hoàn tất: ${error instanceof Error?error.message:'Lỗi không xác định'}. Hệ thống không tự động gửi lại request.`);
    }finally{
      setBusy(false);
    }
  }

  const validCount=checked.filter(row=>row.row_status==='valid_new').length;
  const duplicateCount=checked.filter(row=>row.row_status==='duplicate').length;
  const invalidCount=checked.filter(row=>row.row_status==='invalid').length;
  const backendErrorCount=checked.filter(row=>row.error_message==='Không kiểm tra được số điện thoại').length;

  return <section className='cold-data-panel'>
    <div className='cold-data-head'><div><h2>Kho Data lạnh</h2><p>Quản lý Data lạnh theo danh sách/lô nhập.</p></div><div className='cold-data-head-actions'>{canImport&&<button className='primary' type='button' onClick={()=>{reset();setWizard(true);}}>+ Nhập Data</button>}</div></div>
    {canManage&&<section className='management-summary-strip cold-data-summary'><div><span>TỔNG DATA LẠNH</span><b>{totalColdData.toLocaleString('vi-VN')}</b></div><div><span>CHƯA PHÂN</span><b>{totalUnassigned.toLocaleString('vi-VN')}</b></div><div><span>ĐÃ PHÂN</span><b>{totalAssigned.toLocaleString('vi-VN')}</b></div><div><span>SỐ DANH SÁCH DATA</span><b>{batches.length.toLocaleString('vi-VN')}</b></div></section>}
    <div className='reconcile-table-wrap cold-data-table'><table className='reconcile-table'><thead><tr><th>Tên danh sách Data</th><th>File gốc</th><th>Tổng Data</th><th>Chưa phân</th><th>Đã phân</th><th>Ngày nhập</th><th>Người nhập</th><th>Thao tác</th></tr></thead><tbody>{batches.length===0?<tr><td colSpan={8}>Kho Data lạnh chưa có lô Data.</td></tr>:batches.map(batch=><tr key={batch.batch_id}><td><b>{batch.batch_name||'Chưa đặt tên'}</b></td><td title={batch.original_filename}>{batch.original_filename}</td><td><b>{batch.total_count.toLocaleString('vi-VN')}</b></td><td>{batch.unassigned_count.toLocaleString('vi-VN')}</td><td>{batch.assigned_count.toLocaleString('vi-VN')}</td><td>{new Date(batch.imported_at).toLocaleDateString('vi-VN')}</td><td>{batch.imported_by_name||'—'}</td><td><div className='cold-batch-actions'><button type='button' disabled={!batch.unassigned_count} onClick={()=>void openDistribution(batch)}>Phân Data</button><button type='button' onClick={async()=>{setSelectedBatch(batch);if(await loadColdPool(batch))setDetailOpen(true);}}>Xem chi tiết</button></div></td></tr>)}</tbody></table></div>
    {message&&<div className={message.startsWith('Đã')?'lead-message success':'lead-message'}>{message}</div>}
    {detailOpen&&selectedBatch&&<div className='modal-backdrop cold-import-backdrop'><section className='modal cold-import-modal cold-detail-modal'><div className='cold-import-title'><div><small>CHI TIẾT LÔ DATA</small><h2>{selectedBatch.batch_name||'Danh sách Data'}</h2></div><button type='button' onClick={()=>setDetailOpen(false)}>×</button></div><div className='cold-import-body'><div className='reconcile-table-wrap cold-preview-table'><table className='reconcile-table'><thead><tr><th>Dòng</th><th>Mã KH</th><th>Khách hàng</th><th>SĐT</th><th>Trạng thái</th><th>Nhân sự phụ trách</th></tr></thead><tbody>{visibleColdRows.map(row=><tr key={row.lead_id}><td>{row.source_row_number??'—'}</td><td>{'KH'+String(row.lead_id).padStart(5,'0')}</td><td>{row.customer_name||'Chưa có tên'}</td><td>{'•••• '+row.phone_last6}</td><td>{row.assignment_id?'Đã phân':'Chưa phân'}</td><td>{row.assignee_name||'—'}</td></tr>)}</tbody></table></div><div className='cold-import-actions'><button type='button' onClick={()=>setDetailOpen(false)}>Đóng</button></div></div></section></div>}
    {distributionOpen&&<div className='modal-backdrop cold-import-backdrop'><section className='modal cold-import-modal cold-distribution-modal'><div className='cold-import-title'><div><small>GIAI ĐOẠN 2B</small><h2>Phân Data cho Khối Kinh doanh</h2></div><button type='button' onClick={()=>setDistributionOpen(false)}>×</button></div><div className='cold-import-body'><div className='cold-batch-distribution-summary'><b>Tên danh sách Data: {selectedBatch?.batch_name||'—'}</b><span>Tổng Data: {(selectedBatch?.total_count||0).toLocaleString('vi-VN')}</span><span>Đã phân: {(selectedBatch?.assigned_count||assignedCount).toLocaleString('vi-VN')}</span><span>Chưa phân: {(selectedBatch?.unassigned_count||unassigned.length).toLocaleString('vi-VN')}</span></div><label className='cold-take-method'>Cách lấy<select value={takeMethod} onChange={e=>setTakeMethod(e.target.value as 'sequential'|'random')}><option value='sequential'>Lần lượt theo danh sách</option><option value='random'>Ngẫu nhiên</option></select></label><div className='cold-telesale-list'>{telesales.length===0?<p>Chưa có nhân sự Khối Kinh doanh đang hoạt động.</p>:telesales.map(user=><label key={user.id}><input type='checkbox' checked={chosenUsers.includes(user.id)} onChange={e=>setChosenUsers(current=>e.target.checked?[...current,user.id]:current.filter(id=>id!==user.id))}/><span><b>{user.full_name}</b><small>{user.department_name}</small></span><input type='number' min='0' max={currentUnassigned} disabled={!chosenUsers.includes(user.id)} value={chosenUsers.includes(user.id)?quantities[user.id]||0:0} onChange={e=>setQuantities(current=>({...current,[user.id]:Number(e.target.value)}))}/></label>)}</div>{allocated>currentUnassigned&&<div className='lead-message'>Tổng số lượng phân không được vượt {currentUnassigned} Data Chưa phân trong lô.</div>}<div className='cold-allocation-total'>Sẽ phân: <b>{allocated}</b> · Còn lại: <b>{Math.max(0,currentUnassigned-allocated)}</b></div><div className='cold-import-actions'><button type='button' disabled={assigning} onClick={()=>setDistributionOpen(false)}>Hủy</button><button className='primary' type='button' disabled={assigning||allocated===0||allocated>currentUnassigned} onClick={()=>void confirmDistribution()}>{assigning?'Đang phân...':'Xác nhận phân Data'}</button></div></div></section></div>}
    {!canImport&&<div className='readonly-notice'>Tài khoản chưa có quyền Import và kiểm tra Data lạnh.</div>}
    {wizard&&<div className='modal-backdrop cold-import-backdrop'><section className='modal cold-import-modal'>
      <div className='cold-import-title'><div><small>GIAI ĐOẠN 2A · BƯỚC {step}/5</small><h2>{step===1?'Chọn file Excel/CSV':step===2?'Ghép cột':step===3?'Kiểm tra Data':step===4?'Xác nhận nhập':'Kết quả'}</h2></div><button type='button' onClick={reset}>×</button></div>
      <div className='cold-import-steps'>{[1,2,3,4,5].map(value=><span key={value} className={value<=step?'active':''}>{value}</span>)}</div>
      {step===1&&<div className='cold-import-body'><label className='cold-batch-name'>Tên Data<input value={batchName} onChange={e=>setBatchName(e.target.value)} placeholder='Tự điền từ tên file, có thể sửa lại'/><small>Tên lô Data dùng để tra cứu và phân Data sau này.</small></label><label className='cold-file-drop'><b>Chọn file Excel hoặc CSV</b><span>Hỗ trợ .xlsx, .xls, .csv</span><input type='file' accept='.xlsx,.xls,.csv' onChange={e=>void chooseFile(e)}/></label>{message&&<div className='lead-message'>{message}</div>}</div>}
      {step===2&&<div className='cold-import-body'><p className='muted'><b>{fileName}</b> · {parsed.length} dòng. Ghép cột trong file với trường THEODOIDATA.</p>{isExcel&&<label className='cold-batch-name'>Dòng tiêu đề<select value={headerRowIndex} onChange={e=>applyExcelHeader(excelRows,Number(e.target.value))}>{excelRows.slice(0,30).map((row,index)=><option key={index} value={index}>Dòng {index+1}{row.some(cell=>normalizeCell(cell))?` · ${row.map(cell=>normalizeCell(cell)).filter(Boolean).slice(0,3).join(' | ')}`:''}</option>)}</select><small>Hệ thống tự nhận diện; chỉ đổi khi file có cấu trúc đặc biệt.</small></label>}<div className='cold-mapping-grid'>{(Object.keys(fieldLabels) as (keyof Mapping)[]).map(key=><label key={key}>{fieldLabels[key]}{key==='phone'&&' *'}<select value={mapping[key]} onChange={e=>setMapping(current=>({...current,[key]:e.target.value}))}><option value=''>Không ghép</option>{headers.map(header=><option key={header}>{header}</option>)}</select></label>)}</div>{message&&<div className='lead-message'>{message}</div>}{busy&&<div className='cold-validation-progress' role='status' aria-live='polite'><span className='cold-progress-spinner' aria-hidden='true'></span><b>{message||`Đang kiểm tra dữ liệu · 0/${parsed.length}`}</b><small>Hệ thống vẫn đang xử lý. Vui lòng không đóng cửa sổ.</small></div>}<div className='cold-import-actions'><button type='button' disabled={busy} onClick={()=>setStep(1)}>Quay lại</button><button className='primary' type='button' disabled={busy} onClick={()=>void validateRows()}>{busy?'Đang kiểm tra...':'Tiếp tục kiểm tra'}</button></div></div>}
      {step===3&&<div className='cold-import-body'><div className='cold-check-summary'><b>{validCount} Data mới</b><span>{duplicateCount} trùng</span><span>{invalidCount} lỗi</span></div><div className='reconcile-table-wrap cold-preview-table'><table className='reconcile-table'><thead><tr><th>Dòng</th><th>Tên khách</th><th>SĐT</th><th>Địa chỉ / Khu vực</th><th>Email</th><th>Ngày sinh</th><th>Công ty</th><th>Chức vụ</th><th>Kết quả</th></tr></thead><tbody>{checked.map(row=><tr key={row.row_number}><td>{row.row_number}</td><td>{row.customer_name||'—'}</td><td>{row.phone||'—'}</td><td>{row.address||'—'}</td><td>{row.email||'—'}</td><td>{row.date_of_birth?new Date(row.date_of_birth+'T00:00:00').toLocaleDateString('vi-VN'):'—'}</td><td>{row.company||'—'}</td><td>{row.job_title||'—'}</td><td><span className={row.row_status==='valid_new'?'status-chip ok':'status-chip issue'}>{row.row_status==='valid_new'?'Data mới':row.row_status==='duplicate'?'Trùng':row.error_message||'Lỗi'}</span></td></tr>)}</tbody></table></div><div className='cold-import-actions'><button type='button' onClick={()=>setStep(2)}>Quay lại</button><button className='primary' type='button' disabled={!validCount||backendErrorCount>0} onClick={()=>setStep(4)}>{backendErrorCount>0?'Có lỗi kiểm tra SĐT':'Tiếp tục'}</button></div></div>}
      {step===4&&<div className='cold-import-body'><div className='cold-confirm-box'><h3>Xác nhận nhập vào Kho Data lạnh</h3><p><b>{validCount}</b> Data mới sẽ được tạo thành khách hàng trạng thái <b>Chưa phân</b>.</p><p>{duplicateCount} dòng trùng và {invalidCount} dòng lỗi sẽ không tạo Lead mới.</p><p>Không giao Telesale · Không tạo assignment · Không thay đổi owner legacy.</p></div>{message&&<div className='lead-message'>{message}</div>}<div className='cold-import-actions'><button type='button' disabled={busy} onClick={()=>setStep(3)}>Quay lại</button><button className='primary' type='button' disabled={busy||!canImport} onClick={()=>void commitImport()}>{busy?'Đang nhập dữ liệu...':'Xác nhận nhập'}</button></div></div>}
      {step===5&&<div className='cold-import-body cold-result'><span className='cold-result-icon'>✓</span><h3>Nhập Data lạnh hoàn tất</h3><p>Đã tạo <b>{result?.created_count||0}</b> khách hàng mới. Trùng: {duplicateCount}. Lỗi: {invalidCount}.</p><p>Data đã xuất hiện trong Kho Data lạnh và Danh sách khách hàng toàn hệ thống, chưa được phân cho Telesale.</p><button className='primary' type='button' onClick={reset}>Hoàn tất</button></div>}
    </section></div>}
  </section>;
}
