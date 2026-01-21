package main

import (
	"context"
	"encoding/hex"
	"fmt"
	"math/big"
	"os"
	"path/filepath"

	"github.com/ethereum/go-ethereum/accounts"
	"github.com/ethereum/go-ethereum/accounts/keystore"
	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/core/types"
	"github.com/ethereum/go-ethereum/crypto"
	"github.com/ethereum/go-ethereum/ethclient"
	"github.com/ethereum/go-ethereum/params"
	"github.com/tyler-smith/go-bip32"
	"github.com/tyler-smith/go-bip39"
)

type App struct {
	ctx    context.Context
	ks     *keystore.KeyStore
	client *ethclient.Client
}

const rpcURL = "http://80.78.26.243:8545"


func NewApp() *App {
	return &App{}
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	pwd, _ := os.Getwd()
	keystorePath := filepath.Join(pwd, "keystore")
	if _, err := os.Stat(keystorePath); os.IsNotExist(err) {
		os.MkdirAll(keystorePath, 0700)
	}
	// Initialisation du Keystore
	a.ks = keystore.NewKeyStore(keystorePath, keystore.StandardScryptN, keystore.StandardScryptP)
	
	// Connexion RPC (Optionnel au démarrage)
	client, err := ethclient.Dial(rpcURL)
	if err == nil {
		a.client = client
		fmt.Println("✅ Connecté RPC")
	}
}

// 1. GÉNÉRER 24 MOTS (BIP-39)
func (a *App) GenerateNewMnemonic() string {
	// 256 bits d'entropie = 24 mots
	entropy, _ := bip39.NewEntropy(256)
	mnemonic, _ := bip39.NewMnemonic(entropy)
	return mnemonic
}

// 2. TRANSFORMER MOTS -> KEYSTORE (Dérivation m/44'/60'/0'/0/0)
func (a *App) ImportMnemonic(mnemonic string, password string) string {
	if !bip39.IsMnemonicValid(mnemonic) {
		return "Erreur: Mots invalides"
	}

	// A. Mnemonic -> Seed
	seed := bip39.NewSeed(mnemonic, "")

	// B. Master Key
	masterKey, err := bip32.NewMasterKey(seed)
	if err != nil { return "Erreur MasterKey" }

	// C. Dérivation Standard Ethereum (m/44'/60'/0'/0/0)
	// 44' (Purpose)
	key, _ := masterKey.NewChildKey(bip32.FirstHardenedChild + 44)
	// 60' (Coin Type: ETH)
	key, _ = key.NewChildKey(bip32.FirstHardenedChild + 60)
	// 0' (Account)
	key, _ = key.NewChildKey(bip32.FirstHardenedChild + 0)
	// 0 (Change)
	key, _ = key.NewChildKey(0)
	// 0 (Index)
	key, _ = key.NewChildKey(0)

	// D. Conversion en Clé Privée ECDSA pour Geth
	rawKey := key.Key // 32 bytes
	privateKey, err := crypto.ToECDSA(rawKey)
	if err != nil { return "Erreur conversion ECDSA" }

	// E. Import dans le Keystore Geth
	account, err := a.ks.ImportECDSA(privateKey, password)
	if err != nil { return "Erreur Import Keystore: " + err.Error() }

	return account.Address.Hex()
}

// ExportPrivateKey (VERSION ROBUSTE)
func (a *App) ExportPrivateKey(accountAddr string, password string) string {
	if a.ks == nil { return "Erreur: Keystore non chargé" }

	// 1. Convertir l'adresse reçue (string) en objet Address
	targetAddr := common.HexToAddress(accountAddr)

	// 2. Chercher manuellement le compte dans la liste chargée
	// C'est plus fiable que a.ks.Find() qui bug parfois sur les chemins relatifs
	var targetAccount accounts.Account
	found := false

	for _, acc := range a.ks.Accounts() {
		if acc.Address == targetAddr {
			targetAccount = acc
			found = true
			break
		}
	}

	if !found {
		return "Erreur: Ce compte n'existe pas dans le keystore local."
	}

	// 3. Lire le fichier JSON brut sur le disque via son chemin (URL.Path)
	keyJSON, err := os.ReadFile(targetAccount.URL.Path)
	if err != nil {
		return "Erreur lecture fichier: " + err.Error()
	}

	// 4. Tenter de déchiffrer avec le mot de passe
	key, err := keystore.DecryptKey(keyJSON, password)
	if err != nil {
		// C'est ici que ça échoue si le mot de passe est faux
		return "Erreur: Mot de passe incorrect !"
	}

	// 5. Succès : On extrait la clé privée en Hexadécimal
	privateKeyBytes := crypto.FromECDSA(key.PrivateKey)
	return hex.EncodeToString(privateKeyBytes)
}

// --- Fonctions Utilitaires Existantes ---

func (a *App) GetStoredAccounts() []string {
	if a.ks == nil { return []string{} }
	list := make([]string, 0)
	for _, acc := range a.ks.Accounts() {
		list = append(list, acc.Address.Hex())
	}
	return list
}

func (a *App) GetAccountBalance(address string) string {
	if a.client == nil { return "0.0000" }
	balance, err := a.client.BalanceAt(context.Background(), common.HexToAddress(address), nil)
	if err != nil { return "0.0000" }
	
	fBalance := new(big.Float)
	fBalance.SetString(balance.String())
	val := new(big.Float).Quo(fBalance, big.NewFloat(params.Ether))
	return val.Text('f', 4)
}

// CreateNewAccount (Legacy - Gardé pour compatibilité si besoin, mais on préfère Mnemonic)
func (a *App) CreateNewAccount(password string) string {
	acc, _ := a.ks.NewAccount(password)
	return acc.Address.Hex()
}

// SendTransaction : La fonction clé pour envoyer des fonds
func (a *App) SendTransaction(from string, to string, amountStr string, password string) string {
	if a.client == nil { return "Erreur: Nœud déconnecté" }

	// 1. Conversion Montant (String "1.5") -> Wei (BigInt)
	amountFloat, ok := new(big.Float).SetString(amountStr)
	if !ok { return "Erreur: Montant invalide" }
	
	weiFloat := new(big.Float).Mul(amountFloat, big.NewFloat(params.Ether))
	amountWei, _ := weiFloat.Int(nil)

	// 2. Trouver le compte et le fichier Keystore
	accToFind := accounts.Account{Address: common.HexToAddress(from)}
	acc, err := a.ks.Find(accToFind)
	if err != nil { return "Erreur: Compte introuvable" }

	// 3. Récupérer les infos de la chaine (Nonce, ChainID, Gas)
	ctx := context.Background()
	nonce, err := a.client.PendingNonceAt(ctx, common.HexToAddress(from))
	if err != nil { return "Erreur Nonce: " + err.Error() }

	chainID, err := a.client.ChainID(ctx)
	if err != nil { return "Erreur ChainID: " + err.Error() }

	gasPrice, err := a.client.SuggestGasPrice(ctx)
	if err != nil { return "Erreur GasPrice" }

	// 4. Créer la transaction (Legacy ou EIP1559 selon ton fork, ici Legacy compatible partout)
	// Si ton fork rejette les tx legacy, dis-le moi, on passera en DynamicFeeTx
	tx := types.NewTransaction(nonce, common.HexToAddress(to), amountWei, 21000, gasPrice, nil)

	// 5. Déverrouiller et Signer
	// On lit le fichier keystore temporairement
	keyJSON, _ := os.ReadFile(acc.URL.Path)
	key, err := keystore.DecryptKey(keyJSON, password)
	if err != nil { return "Erreur: Mot de passe incorrect" }

	signer := types.NewEIP155Signer(chainID)
	signedTx, err := types.SignTx(tx, signer, key.PrivateKey)
	if err != nil { return "Erreur Signature: " + err.Error() }

	// 6. Envoyer au réseau
	err = a.client.SendTransaction(ctx, signedTx)
	if err != nil { return "Erreur Envoi: " + err.Error() }

	return signedTx.Hash().Hex() // On retourne le Hash de la TX
}

// VerifyPassword vérifie si le mot de passe déchiffre bien le compte donné
func (a *App) VerifyPassword(accountAddr string, password string) bool {
	if a.ks == nil { return false }

	// 1. Chercher le compte manuellement (comme pour l'export)
	targetAddr := common.HexToAddress(accountAddr)
	var targetAccount accounts.Account
	found := false

	for _, acc := range a.ks.Accounts() {
		if acc.Address == targetAddr {
			targetAccount = acc
			found = true
			break
		}
	}
	if !found { return false }

	// 2. Lire le fichier
	keyJSON, err := os.ReadFile(targetAccount.URL.Path)
	if err != nil { return false }

	// 3. Tenter le déchiffrement
	_, err = keystore.DecryptKey(keyJSON, password)
	
	// Si err est nil, c'est que le mot de passe est bon
	return err == nil
}