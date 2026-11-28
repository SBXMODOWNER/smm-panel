# Advanced SMM Panel Bot & Mini App

A premium Telegram Bot and Web App (Mini App) for SMM panel services. Built specifically for the Bangladesh market with bKash, Nagad, and Telegram Stars payment support.

Powered by Cloudflare Workers (Free Plan), Preact, and D1 Database.

Developed and Modified by: **SBXMODOWNER**

## 🚀 Features

- **Universal SMM API Support:** Connect with any standard SMM Panel API (v2). You are not restricted to any specific panel.
- **Auto Payment Gateway:** Seamless integration with automated payment gateways for BDT.
- **Manual Deposits (bKash & Nagad):** Beautiful, premium UI for users to manually send money via bKash/Nagad and submit TrxID.
- **Telegram Stars Integration:** Users can also pay directly using Telegram Stars.
- **Advanced Admin Panel:** Approve/reject manual deposits, change API settings, manage users, and adjust BDT exchange rates directly from the Telegram Mini App.
- **Custom Branding:** Change the bot's name, logo, colors, and welcome message directly from the Admin Panel.
- **Multi-language Support:** Available in 20 languages.

## 🛠 Deployment Guide

You can deploy this project completely for free using Cloudflare.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/YOUR_GITHUB_USERNAME/YOUR_REPO_NAME)

1. Change `YOUR_GITHUB_USERNAME` and `YOUR_REPO_NAME` in the Deploy button link above to match your repository.
2. Click the **Deploy to Cloudflare** button.
3. Provide your Telegram `BOT_TOKEN`. (For `NOTPANEL_API_KEY`, you can enter any dummy text like `np_live_12345678901234567890123456` during deployment, as we use a custom API system).
4. Once deployed, open your `.workers.dev` link to complete the one-time setup and claim Admin rights.
5. Open your Bot in Telegram, go to **Profile > Admin Panel > Settings** and set up your actual SMM API URL, API Key, bKash/Nagad numbers, and BDT exchange rate.

## 💳 Payment Management

- **bKash/Nagad (Manual):** Users submit TrxID -> Admins can approve or reject from the Admin Panel.
- **Auto Payment:** Custom endpoints (`/wallet/auto` and `/wallet/auto/verify`) handle instant top-ups.
- **Stars:** Processed automatically via Telegram's built-in digital goods payment system.

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.
