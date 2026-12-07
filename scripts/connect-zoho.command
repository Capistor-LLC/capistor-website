#!/usr/bin/env python3
"""Check the Zoho app password without sending mail, then provision the Worker."""
import getpass
import pathlib
import smtplib
import ssl
import subprocess
import sys

root = pathlib.Path(__file__).resolve().parents[1]
address = 'shoaib@capistortechnologies.com'
if not sys.stdin.isatty():
    sys.exit('Run this in a private Terminal window.')
print('Connect Capistor production to Zoho Mail for ' + address)
password = getpass.getpass('Zoho application-specific password (hidden): ').replace(' ', '')
if not password:
    sys.exit('Cancelled.')
try:
    with smtplib.SMTP_SSL('smtp.zoho.com', 465, timeout=15, context=ssl.create_default_context()) as smtp:
        smtp.login(address, password)
except (OSError, smtplib.SMTPException):
    sys.exit('Zoho SMTP sign-in failed. Check the app password and the mailbox SMTP settings.')
subprocess.run([str(root / 'node_modules/.bin/wrangler'), 'secret', 'put', 'ZOHO_SMTP_PASSWORD',
                '--config', 'wrangler.production.jsonc'], cwd=root, input=password, text=True, check=True)
print('Zoho verified and saved in the production Worker. Authentication mail uses separate Supabase SMTP settings.')
