# Smart GCS Manager

This is a "Smart GCS Manager" built with React, TypeScript, and Vite. It provides a web-based interface to browse and manage files in a Google Cloud Storage (GCS) bucket. The "smart" features are powered by the Gemini AI model, which is used to automatically generate metadata, tags, and summaries for files.

## Features

*   Browse and manage files and folders in a GCS bucket.
*   Generate "smart" metadata for files using the Gemini AI model.
*   Upload, download, delete, and rename files and folders.
*   Search for files and folders.
*   View file and folder details.
*   Modern and responsive UI built with Tailwind CSS.

## Main Technologies

*   **Frontend:** React, TypeScript, Vite
*   **Styling:** Tailwind CSS v4
*   **Icons:** Lucide React
*   **AI:** Google Gemini (`gemini-2.5-flash`)

## Architecture

The application is a single-page application (SPA).

*   **`src/App.tsx`:** The main React component that contains the entire UI and application logic.
*   **`services/gcsService.ts`:** A service that abstracts the GCS REST API for file and folder operations.
*   **`services/geminiService.ts`:** A service that interacts with the Gemini API to generate "smart" metadata for files.
*   **`lib/types.ts`:** Contains the TypeScript type definitions for the application.

## Prerequisites

*   Node.js and npm
*   A Google Cloud Storage bucket with CORS configured to allow browser requests.
*   A Gemini API key.

## Installation

1.  Clone the repository.
2.  Install the dependencies:
    ```bash
    npm install
    ```

## Running the Development Server

1.  Create a `.env.local` file in the root of the project and add your Gemini API key:
    ```
    API_KEY=your_gemini_api_key
    ```
2.  Start the Vite development server:
    ```bash
    npm run dev
    ```

## Building for Production

To create a production build, run:

```bash
npm run build
```

This will create a `dist` directory with the optimized and bundled files.

## Development Conventions

*   **Linting:** The project uses ESLint for code linting. To run the linter, use:
    ```bash
    npm run lint
    ```
*   **Styling:** The project uses Tailwind CSS v4. Custom theme properties are defined in `src/global.css` using the `@theme` directive.
*   **API Keys:** The Gemini API key is managed through environment variables and should not be hardcoded. It is loaded from `import.meta.env.API_KEY`.
*   **GCS Interaction:** All interactions with the GCS API are handled by the `gcsService.ts` service.
*   **Gemini Interaction:** All interactions with the Gemini API are handled by the `geminiService.ts` service.
