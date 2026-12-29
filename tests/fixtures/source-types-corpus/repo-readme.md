# tidelog

[![build](https://img.example/build.svg)](https://ci.example) [![license](https://img.example/mit.svg)](LICENSE)

A small command-line tool that records tide readings from a serial sensor and writes them to SQLite.

## Install

```sh
pip install tidelog
```

Requires Python 3.11 or newer.

## Usage

```sh
tidelog watch --port /dev/ttyUSB0 --every 60
```

The default interval is 60 seconds. Readings are stored in `tides.db`. Use `tidelog export` to write a CSV file.

## Notes

- tidelog does not support Windows.
- The plotting code depends on matplotlib.
- Maintained by Yusuf Adeyemi. Released under the MIT license.
