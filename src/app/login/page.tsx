'use client';
import {useState} from 'react';
import {signInWithEmailAndPassword,updatePassword} from 'firebase/auth';
import {doc,getDoc,updateDoc} from 'firebase/firestore';
import {auth,db} from '@/lib/firebase';
import {useStore} from '@/lib/store';
import {loginEmail} from '@/lib/phone';

export default function Login(){
  const {user,mustChangePassword}=useStore();
  const [e,setE]=useState('');const [p,setP]=useState('');const [err,setErr]=useState('');
  const [n1,setN1]=useState('');const [n2,setN2]=useState('');const [busy,setBusy]=useState(false);
  const go=async()=>{setErr('');
    const email=loginEmail(e);
    if(!email){setErr('Enter your mobile number or email.');return}
    let uid='';
    try{uid=(await signInWithEmailAndPassword(auth,email,p)).user.uid}catch{setErr('Mobile number / email or password is wrong.');return}
    // First login with the default password: stay here and set a new one.
    const u=await getDoc(doc(db,'users',uid)).catch(()=>null);
    if(!u?.data()?.mustChangePassword)window.location.href='/';
  };
  const change=async()=>{setErr('');
    if(n1.length<6){setErr('Use at least 6 characters.');return}
    if(n1==='ST1234'){setErr('Choose a password other than the default one.');return}
    if(n1!==n2){setErr('The two passwords do not match.');return}
    setBusy(true);
    try{await updatePassword(auth.currentUser!,n1);await updateDoc(doc(db,'users',auth.currentUser!.uid),{mustChangePassword:false});window.location.href='/'}
    catch{setErr('Could not change the password. Log out, log in again and retry.')}
    setBusy(false);
  };
  if(user&&mustChangePassword) return <div className="mx-auto max-w-sm space-y-3 py-10">
    <h1 className="text-2xl font-bold">Set your password</h1>
    <p className="text-sm text-ink/70">You logged in with the first-time password. Choose your own password to continue.</p>
    <input className="inp" type="password" autoComplete="new-password" placeholder="New password" value={n1} onChange={x=>setN1(x.target.value)}/>
    <input className="inp" type="password" autoComplete="new-password" placeholder="New password again" value={n2} onChange={x=>setN2(x.target.value)}/>
    {err&&<p role="alert" className="text-sm text-label">{err}</p>}
    <button className="btn w-full" disabled={busy} onClick={change}>{busy?'Saving…':'Save password'}</button></div>;
  return <div className="mx-auto max-w-sm space-y-3 py-10"><h1 className="text-2xl font-bold">Log in</h1>
    <p className="text-sm text-ink/70">Customers: log in with your shop&apos;s mobile number to see your customer prices. Staff: use your email.</p>
    <input className="inp" type="text" inputMode="email" autoComplete="username" placeholder="Mobile number or email" value={e} onChange={x=>setE(x.target.value)}/>
    <input className="inp" type="password" autoComplete="current-password" placeholder="Password" value={p} onChange={x=>setP(x.target.value)}/>
    {err&&<p role="alert" className="text-sm text-label">{err}</p>}<button className="btn w-full" onClick={go}>Log in</button></div>;
}
