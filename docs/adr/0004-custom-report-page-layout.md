# Use the custom template grid in inspections and PDFs

Custom templates store page orientation and block positions in their existing
block document. Creating an inspection snapshots the template. The inspection
editor and PDF export read that snapshot and render the same sheet and block
views as the template preview. The sheet shares metadata headers, section title
styles, checkbox glyphs, and footers with built-in forms. The print window uses
standard A4 dimensions for custom sheets and supports mixed orientations.

Documents without a saved page grid keep their existing flowing layout. The
database schema and portable document format stay the same. PDF export saves
the current inspection first so the printed report and embedded document use
the same values.

The template editor checks placement and row growth against the page grid.
Print export reports content that exceeds a block's printable area.

Every custom sheet uses the same title and site metadata header. Contact details
are an optional block. Choice grids share one set of column labels and store
answers as row IDs mapped to option IDs in the existing document JSON.
Duplicating a grid issues new IDs for the copy, its rows, and its options.
Standalone checkboxes and radio buttons store booleans. Standalone radios with
the same group name share one selection within an inspection.
