// Syntax sample only: how a Section, a BoxContainer with its InternalContainer, and leaves nest.
// Every element has its own className, which section.layout.css and section.style.css select it by. Only the Section has an id: section.unmapped.json keys its anchor by it.
// The leaf types (a heading and two buttons) are placeholders; use whichever catalog components fit the content.
// Imports it needs in a page's structure.jsx (copy the export's own lines if they differ):
//   import { Section } from '@wix/origami-system-components/Section'
//   import InternalContainer from '@wix/origami-system-components/InternalContainer'
//   import { Background } from '@origami-wrappers/wixSystemElements/background'
//   import { WRichText } from '@origami-wrappers/wixEditorElements/wrichtext'
//   import { BoxContainer } from '@origami-wrappers/wixEditorElements/boxcontainer'
//   import { Button } from '@origami-wrappers/wixEditorElements/button'
<Section id="s1" className="s1">
    <InternalContainer className="s1-ic" backgroundLayer={[<Background className="s1-bg" />]}>
        <WRichText className="s1-title" richText={{"html":"<h2>Heading</h2>","id":"dataItem-s1-title","type":"Builder.RichText"}} />
        <BoxContainer className="s1-actions" children={
            <InternalContainer className="s1-actions-ic">
                <Button className="s1-a" label={"First"} />
                <Button className="s1-b" label={"Second"} />
            </InternalContainer>
        } />
    </InternalContainer>
</Section>
