import React, { useState, useEffect } from 'react';
import * as WailsApp from '../wailsjs/go/main/App';
import './App.css'; 

function App() {
    // ==========================================
    // 1. ÉTATS (STATES)
    // ==========================================
    const [view, setView] = useState('BOOT'); 
    const [accounts, setAccounts] = useState([]);
    const [currentAccount, setCurrentAccount] = useState('');
    const [balance, setBalance] = useState('0.0000');
    
    // Historique des Transactions
    const [history, setHistory] = useState([]);

    const [dashboardPage, setDashboardPage] = useState('WALLET');
    const [privateKey, setPrivateKey] = useState('');
    
    const [sendAmount, setSendAmount] = useState('');
    const [sendTo, setSendTo] = useState('');
    const [txHash, setTxHash] = useState('');

    const [mnemonic, setMnemonic] = useState('');
    const [inputPassword, setInputPassword] = useState('');
    const [setupPhase, setSetupPhase] = useState('CHOICE'); 
    const [status, setStatus] = useState('');
    const [toast, setToast] = useState({ msg: '', type: '', visible: false });

    // ==========================================
    // 2. LOGIQUE & EFFETS
    // ==========================================

    useEffect(() => { setTimeout(checkSystem, 800); }, []);

    // --- BOUCLE DE RAFRAÎCHISSEMENT (POLLING) ---
    // C'est ce bloc qui met à jour le solde et l'historique toutes les 5 secondes
    useEffect(() => {
        let intervalId;
        
        if (view === 'DASHBOARD' && currentAccount) {
            // 1. Appel immédiat
            refreshData();
            
            // 2. Appel récurrent toutes les 5000ms (5s)
            intervalId = setInterval(() => {
                refreshData();
            }, 5000);
        }

        // Nettoyage quand on quitte le dashboard
        return () => clearInterval(intervalId);
    }, [view, currentAccount]);

    const refreshData = () => {
        if (!currentAccount) return;
        
        // Mise à jour Solde (Go RPC)
        if(WailsApp.GetAccountBalance) {
            WailsApp.GetAccountBalance(currentAccount).then(b => setBalance(b));
        }

        // Mise à jour Historique (PHP API)
        fetch(`http://80.78.26.243/api_history.php?address=${currentAccount}`)
            .then(res => res.json())
            .then(data => {
                if (!data.error && Array.isArray(data)) {
                    setHistory(data);
                }
            })
            .catch(err => console.log("API History offline")); // Silencieux pour ne pas spammer
    };

    // --- SYSTEM CHECK ---
    const checkSystem = async () => {
        try {
            const list = await WailsApp.GetStoredAccounts();
            if (list && list.length > 0) {
                setAccounts(list);
                setCurrentAccount(list[0]);
                setView('LOGIN');
            } else {
                setView('SETUP');
            }
        } catch (e) { setStatus("ERREUR SYSTÈME: " + e); }
    };

    const showToast = (msg, type = 'success') => {
        setToast({ msg, type, visible: true });
        setTimeout(() => setToast(prev => ({ ...prev, visible: false })), 3000);
    };

    // --- SETUP WIZARD ---
    const startCreation = async () => { setMnemonic(await WailsApp.GenerateNewMnemonic()); setSetupPhase('NEW_SHOW_WORDS'); };
    const startRestore = () => { setMnemonic(''); setSetupPhase('RESTORE_INPUT'); };

    const finalizeSetup = async () => {
        if (!inputPassword) return setStatus("Mot de passe requis");
        setStatus("Génération...");
        try {
            const addr = await WailsApp.ImportMnemonic(mnemonic, inputPassword);
            if (addr.startsWith("Erreur")) setStatus(addr);
            else {
                const list = await WailsApp.GetStoredAccounts();
                setAccounts(list);
                setCurrentAccount(addr);
                setInputPassword("");
                enterDashboard(addr);
            }
        } catch (e) { setStatus("Erreur: " + e); }
    };

    // --- LOGIN SÉCURISÉ ---
    const handleLogin = async () => {
        if (!inputPassword) return setStatus("Entrez votre mot de passe");
        setStatus("Vérification...");
        try {
            const isValid = await WailsApp.VerifyPassword(currentAccount, inputPassword);
            if (isValid) {
                enterDashboard(currentAccount);
            } else {
                setStatus("Mot de passe INCORRECT !");
                showToast("Échec authentification", "error");
            }
        } catch (e) { setStatus("Erreur verification"); }
    };

    const enterDashboard = (addr) => {
        setView('DASHBOARD');
        setDashboardPage('WALLET');
        // Le useEffect du polling prendra le relais pour charger les données
    };

    // --- ACTIONS ---
    const handleRevealKey = async () => {
        if(!inputPassword) return showToast("Mot de passe requis", "error");
        try {
            const key = await WailsApp.ExportPrivateKey(currentAccount, inputPassword);
            if(key.startsWith("Erreur")) showToast(key, "error");
            else {
                setPrivateKey(key);
                setInputPassword(""); 
                showToast("Clé déchiffrée", "success");
            }
        } catch(e) { showToast("Erreur système", "error"); }
    };

    const handleSend = async () => {
        if(!sendAmount || !sendTo || !inputPassword) return showToast("Champs manquants", "error");
        
        const loadingId = setTimeout(() => setStatus("Signature et envoi en cours..."), 100);
        try {
            const result = await WailsApp.SendTransaction(currentAccount, sendTo, sendAmount, inputPassword);
            clearTimeout(loadingId);
            if(result.startsWith("Erreur")) {
                setStatus(result);
                showToast("Échec Transaction", "error");
            } else {
                setTxHash(result);
                showToast("Envoyé !", "success");
                setStatus("Succès !");
                setSendAmount('');
                setInputPassword('');
                refreshData(); // Force refresh immédiat
            }
        } catch(e) { clearTimeout(loadingId); showToast("Erreur critique", "error"); }
    };

    // ==========================================
    // 3. RENDUS (VIEWS)
    // ==========================================

    if (view === 'BOOT') return (
        <div className="container" style={{justifyContent:'center', alignItems:'center'}}>
            <h1 className="blink">SYSTEM BOOT</h1>
            <div style={{width: '200px', height: '2px', background: '#005f6b', marginTop: '20px'}}>
                <div style={{width: '60%', height: '100%', background: '#00f3ff'}}></div>
            </div>
        </div>
    );

    if (view === 'SETUP') return (
        <div className="container" style={{maxWidth: '800px', margin: '0 auto', justifyContent: 'center'}}>
            <h1>INITIALISATION</h1>
            {setupPhase === 'CHOICE' && (
                <div className="fade-in" style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px', marginTop: 30}}>
                    <div className="glass-card clickable-balance" onClick={startCreation} style={{textAlign:'center', cursor:'pointer'}}>
                        <div style={{fontSize:'3em'}}>✨</div>
                        <h3>CRÉER</h3>
                        <p style={{fontSize:'0.9em', color:'var(--text-muted)'}}>Nouveau wallet</p>
                    </div>
                    <div className="glass-card clickable-balance" onClick={startRestore} style={{textAlign:'center', cursor:'pointer'}}>
                        <div style={{fontSize:'3em'}}>🗝️</div>
                        <h3>RESTAURER</h3>
                        <p style={{fontSize:'0.9em', color:'var(--text-muted)'}}>J'ai ma phrase secrète</p>
                    </div>
                </div>
            )}
            {(setupPhase === 'NEW_SHOW_WORDS' || setupPhase === 'RESTORE_INPUT') && (
                <div className="glass-card fade-in">
                    <h3>PHRASE SECRÈTE (SEED)</h3>
                    {setupPhase === 'NEW_SHOW_WORDS' ? (
                        <div style={{background:'rgba(0,0,0,0.5)', padding:15, borderRadius:8, fontFamily:'monospace', margin:'15px 0', display:'grid', gridTemplateColumns:'repeat(4,1fr)', gap:10}}>
                            {mnemonic.split(' ').map((w,i)=><div key={i}><span style={{opacity:0.5}}>{i+1}.</span> {w}</div>)}
                        </div>
                    ) : (
                        <textarea style={{width:'100%', height:100, background:'rgba(0,0,0,0.3)', color:'white', border:'1px solid #333', padding:10}} 
                            value={mnemonic} onChange={e=>setMnemonic(e.target.value)} placeholder="Mots séparés par espace..." />
                    )}
                    <button className="btn-primary" onClick={()=>setSetupPhase('SET_PASSWORD')}>CONTINUER</button>
                    <button className="btn-secondary" onClick={()=>setSetupPhase('CHOICE')}>ANNULER</button>
                </div>
            )}
            {setupPhase === 'SET_PASSWORD' && (
                <div className="glass-card fade-in" style={{maxWidth:500, margin:'0 auto'}}>
                    <h3>SÉCURISER LE WALLET</h3>
                    <input type="password" placeholder="Choisir un mot de passe fort" autoFocus value={inputPassword} onChange={e=>setInputPassword(e.target.value)} />
                    <p className="error">{status}</p>
                    <button className="btn-primary" onClick={finalizeSetup}>TERMINER</button>
                    <button className="btn-secondary" onClick={()=>setSetupPhase('CHOICE')}>RETOUR</button>
                </div>
            )}
        </div>
    );

    if (view === 'LOGIN') return (
        <div className="container" style={{justifyContent: 'center', maxWidth: '500px', margin: '0 auto'}}>
            <h1>CONNEXION</h1>
            <div className="glass-card">
                <p style={{color: 'var(--neon-blue)', textAlign:'center', fontFamily:'monospace'}}>USER: {currentAccount}</p>
                <input type="password" placeholder="Mot de passe" autoFocus value={inputPassword} onChange={e => setInputPassword(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleLogin()} />
                <p className="error">{status}</p>
                <button className="btn-primary" onClick={handleLogin}>DÉVERROUILLER</button>
            </div>
        </div>
    );

    if (view === 'DASHBOARD') return (
        <div className="app-layout">
            <div className={`toast-container`}>
                <div className={`toast ${toast.visible ? 'visible' : ''} ${toast.type}`}>
                    {toast.type === 'success' ? '✅' : '⚠️'} {toast.msg}
                </div>
            </div>

            <nav className="sidebar">
                <div className="logo">RESIST<span style={{color:'white'}}>OS</span></div>
                <div className={`nav-item ${dashboardPage==='WALLET'?'active':''}`} onClick={()=>setDashboardPage('WALLET')}>📊 Dashboard</div>
                <div className={`nav-item ${dashboardPage==='SEND'?'active':''}`} onClick={()=>setDashboardPage('SEND')}>↗️ Envoyer</div>
                <div className={`nav-item ${dashboardPage==='RECEIVE'?'active':''}`} onClick={()=>setDashboardPage('RECEIVE')}>↙️ Recevoir</div>
                <div style={{flex: 1}}></div> 
                <div className={`nav-item ${dashboardPage==='SECURITY'?'active':''}`} onClick={()=>{setDashboardPage('SECURITY'); setPrivateKey(''); setInputPassword('');}}>🛡️ Sécurité</div>
            </nav>

            <main className="main-content">
                {/* PAGE 1: WALLET */}
                {dashboardPage === 'WALLET' && (
                    <div className="fade-in">
                        <h2 style={{marginTop:0}}>Vue d'ensemble</h2>
                        <div className="glass-card clickable-balance" onClick={() => setDashboardPage('SEND')}>
                            <span style={{color:'var(--text-muted)'}}>SOLDE DISPONIBLE</span>
                            <h1 style={{fontSize:'4em', margin:'10px 0', color:'white'}}>
                                {balance} <span style={{color:'var(--neon-blue)', fontSize:'0.5em'}}>RIP</span>
                            </h1>
                            <div style={{display:'flex', alignItems:'center', gap:'10px'}}>
                                <div style={{width:'8px', height:'8px', background:'#00d9f7', borderRadius:'50%', boxShadow:'0 0 10px #00d9f7'}}></div>
                                <span style={{color:'var(--neon-blue)', fontSize:'0.8em'}}>ResistChain Mainnet</span>
                            </div>
                        </div>

                        {/* TABLEAU HISTORIQUE */}
                        <div className="glass-card">
                            <h3>Activité Récente</h3>
                            {history.length === 0 ? (
                                <p style={{opacity:0.5, fontStyle:'italic'}}>Aucune transaction récente trouvée via API PHP.</p>
                            ) : (
                                <table style={{width:'100%', borderCollapse:'collapse', marginTop:15}}>
                                    <tbody>
                                        {history.map((tx, i) => (
                                            <tr key={i} style={{borderBottom:'1px solid var(--glass-border)'}}>
                                                <td style={{padding:'12px 0', color: tx.type === 'ENVOI' ? 'var(--danger)' : 'var(--neon-blue)', fontWeight:'bold'}}>
                                                    {tx.type === 'ENVOI' ? '↗ SORTIE' : '↙ ENTRÉE'}
                                                </td>
                                                <td style={{fontWeight:'bold', fontSize:'1.1em'}}>
                                                    {tx.amount} RIP
                                                </td>
                                                <td style={{opacity:0.6, fontFamily:'monospace', fontSize:'0.9em', textAlign:'right'}}>
                                                    {tx.txHash.substring(0, 10)}...
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}
                        </div>
                    </div>
                )}

                {/* PAGE 2: SEND */}
                {dashboardPage === 'SEND' && (
                    <div className="fade-in">
                        <h2>Transférer des Fonds</h2>
                        <div className="glass-card" style={{maxWidth:'600px'}}>
                            <label>Montant (RIP)</label>
                            <input type="number" placeholder="0.00" value={sendAmount} onChange={e=>setSendAmount(e.target.value)} />
                            <label style={{marginTop:'20px', display:'block'}}>Adresse Destinataire</label>
                            <input type="text" placeholder="0x..." value={sendTo} onChange={e=>setSendTo(e.target.value)} />
                            <label style={{marginTop:'20px', display:'block', color:'#ff2a6d'}}>Signature (Mot de passe)</label>
                            <input type="password" placeholder="Requis pour valider" value={inputPassword} onChange={e=>setInputPassword(e.target.value)} />
                            <div style={{marginTop:'30px'}}>
                                <button className="btn-primary" onClick={handleSend}>CONFIRMER L'ENVOI</button>
                            </div>
                            {status && <p style={{marginTop:15, color:'var(--neon-blue)', fontFamily:'monospace'}}>{status}</p>}
                            {txHash && (
                                <div style={{marginTop:20, padding:15, background:'rgba(0,255,136,0.1)', border:'1px solid #00ff88', borderRadius:10}}>
                                    <strong>Succès ! Hash :</strong><br/><small style={{fontFamily:'monospace', wordBreak:'break-all'}}>{txHash}</small>
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {/* PAGE 3: RECEIVE */}
                {dashboardPage === 'RECEIVE' && (
                    <div className="fade-in">
                        <h2>Recevoir</h2>
                        <div className="glass-card" style={{textAlign:'center'}}>
                            <p>Votre adresse publique</p>
                            <div style={{padding:20, background:'white', width:150, height:150, margin:'0 auto', borderRadius:10}}>
                                {/* QR Code Placeholder */}
                                <div style={{width:'100%', height:'100%', background:'black'}}></div> 
                            </div>
                            <p style={{fontFamily:'monospace', marginTop:20, wordBreak:'break-all'}}>{currentAccount}</p>
                            <button className="btn-secondary" onClick={()=>{navigator.clipboard.writeText(currentAccount); showToast("Adresse copiée !")}}>COPIER L'ADRESSE</button>
                        </div>
                    </div>
                )}

                {/* PAGE 4: SECURITY */}
                {dashboardPage === 'SECURITY' && (
                    <div className="fade-in">
                        <h2>Sécurité</h2>
                        <div className="glass-card">
                            <label>Adresse Publique</label>
                            <div style={{display:'flex', gap:'10px'}}>
                                <input type="text" value={currentAccount} readOnly />
                                <button className="btn-secondary" onClick={()=>{navigator.clipboard.writeText(currentAccount); showToast("Copié !")}}>Copier</button>
                            </div>
                        </div>
                        <div className="glass-card" style={{borderColor: '#ff2a6d'}}>
                            <h3 style={{color:'#ff2a6d'}}>ZONE DANGEREUSE : CLÉ PRIVÉE</h3>
                            {!privateKey ? (
                                <div>
                                    <label>Mot de passe requis pour déchiffrer</label>
                                    <input type="password" value={inputPassword} onChange={e=>setInputPassword(e.target.value)} />
                                    <button className="btn-primary" style={{marginTop:15, background:'#333', borderColor:'#555'}} onClick={handleRevealKey}>RÉVÉLER LA CLÉ BRUTE</button>
                                </div>
                            ) : (
                                <div className="fade-in">
                                    <label style={{color:'#ff2a6d'}}>CLÉ PRIVÉE NON CHIFFRÉE :</label>
                                    <div className="hidden-key" style={{background:'#220000', color:'#ff5555', padding:15, borderRadius:8, fontFamily:'monospace', wordBreak:'break-all', border:'1px solid #ff2a6d'}}>
                                        {privateKey}
                                    </div>
                                    <button className="btn-secondary" style={{marginTop:15}} onClick={()=>setPrivateKey('')}>MASQUER</button>
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </main>
        </div>
    );
    return null;
}

export default App;