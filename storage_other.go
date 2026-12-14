//go:build !windows

package main

import "os"

func replaceFile(source, dest string) error { return os.Rename(source, dest) }
