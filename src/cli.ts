#!/usr/bin/env bun
import { writeFile } from 'node:fs/promises'
import process from 'node:process'
import { convertShareUrlToMarkdown } from './lib/extract'
import { getErrorMessage } from './lib/errors'

const PACKAGE_VERSION = '0.1.0'

type ParsedArgs = {
  includeMetadata: boolean
  outputPath?: string
  showHelp: boolean
  showVersion: boolean
  stdout: boolean
  title?: string
  url?: string
  disableCache: boolean
  enableBrowserFallback: boolean
}

function parseArgs(argv: string[]): ParsedArgs {
  const parsed: ParsedArgs = {
    includeMetadata: true,
    showHelp: false,
    showVersion: false,
    stdout: false,
    disableCache: false,
    enableBrowserFallback: true,
  }

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]

    switch (token) {
      case '-h':
      case '--help':
        parsed.showHelp = true
        break
      case '-v':
      case '--version':
        parsed.showVersion = true
        break
      case '-o':
      case '--output':
        parsed.outputPath = argv[index + 1]
        index += 1
        break
      case '--stdout':
        parsed.stdout = true
        break
      case '--title':
        parsed.title = argv[index + 1]
        index += 1
        break
      case '--no-metadata':
        parsed.includeMetadata = false
        break
      case '--disable-cache':
        parsed.disableCache = true
        break
      case '--no-browser-fallback':
        parsed.enableBrowserFallback = false
        break
      default:
        if (!token.startsWith('-') && !parsed.url) {
          parsed.url = token
          break
        }

        throw new Error(`unknown argument: ${token}`)
    }
  }

  return parsed
}

function renderHelp(): string {
  return [
    `Usage: chatdump <share-url> [options]`,
    '',
    'Options:',
    '  -o, --output <path>       Write Markdown to a file',
    '  --stdout                  Print Markdown to stdout even when writing a file',
    '  --title <text>            Override the extracted title',
    '  --no-metadata             Omit the metadata header',
    '  --disable-cache           Skip the share-conversation cache',
    '  --no-browser-fallback     Disable browser fallback when static extraction fails',
    '  -v, --version             Show version',
    '  -h, --help                Show this help text',
    '',
    'Supported platforms: ChatGPT, Claude, Gemini, Grok, and Meta AI.',
  ].join('\n')
}

async function main() {
  let args: ParsedArgs

  try {
    args = parseArgs(process.argv.slice(2))
  } catch (cause) {
    process.stderr.write(`${getErrorMessage(cause)}\n`)
    process.stderr.write(`${renderHelp()}\n`)
    process.exit(1)
    return
  }

  if (args.showVersion) {
    process.stdout.write(`chatdump ${PACKAGE_VERSION}\n`)
    return
  }

  if (args.showHelp || !args.url) {
    process.stdout.write(`${renderHelp()}\n`)
    process.exit(args.showHelp ? 0 : 1)
    return
  }

  try {
    const result = await convertShareUrlToMarkdown(args.url, {
      includeMetadata: args.includeMetadata,
      title: args.title,
      disableCache: args.disableCache,
      enableBrowserFallback: args.enableBrowserFallback,
    })

    if (args.outputPath) {
      await writeFile(args.outputPath, result.markdown, 'utf8')
    }

    if (!args.outputPath || args.stdout) {
      process.stdout.write(result.markdown)
    }

    if (result.warnings.length > 0) {
      process.stderr.write(`${result.warnings.join('\n')}\n`)
    }
  } catch (cause) {
    process.stderr.write(`${getErrorMessage(cause)}\n`)
    process.exit(1)
  }
}

await main()
