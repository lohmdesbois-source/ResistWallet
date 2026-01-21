package main

import (
	"github.com/ethereum/go-ethereum/accounts/keystore"
)

// CreateAccount crée un nouveau fichier keystore chiffré
func (a *App) CreateAccount(password string) string {
	// Dossier où stocker les clés
	ks := keystore.NewKeyStore("./keystore", keystore.StandardScryptN, keystore.StandardScryptP)
	account, err := ks.NewAccount(password)
	if err != nil {
		return "Erreur : " + err.Error()
	}
	return account.Address.Hex()
}