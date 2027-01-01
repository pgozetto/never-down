#!/bin/sh
# Runs once, on the first start. The app gets its own login, which is not the database's administrator.
set -e
psql -v ON_ERROR_STOP=1 -v pw="$APP_PASSWORD" -U postgres <<'SQL'
create role never_down login createrole password :'pw';
create database never_down owner never_down;
SQL
