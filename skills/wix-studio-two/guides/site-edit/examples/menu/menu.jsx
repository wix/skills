// Copy this Menu's structure and icon data.
// Choose IDs that do not collide with existing identities and update their references together.
// Use references/links-and-menu.md for placement, paint and presets.
// Add these imports to the header's structure.jsx with exactly these paths, skipping any it already has:
//   import { Menu } from '@origami-wrappers/wixEditorElements/menu'
//   import InternalContainer from '@wix/origami-system-components/InternalContainer'
//   import { media } from '@wix/sdk'
//   import { svg } from '@wix/origami-runtime'
//   import CUSTOM_MAIN_MENU from '../../../global/menus/CUSTOM_MAIN_MENU'
// Items: global/menus/CUSTOM_MAIN_MENU.json (shape in menu-items.json).

<Menu
    id="comp-menu"
    className="comp-menu"
    elementProps={{
        hamburgerMenu: {
            content: <InternalContainer className="comp-menu-content" />,
            headerContent: <InternalContainer className="comp-menu-header" />,
            elementProps: {
                hamburgerCloseButton: {
                    elementProps: {
                        animatedIcon: {
                            svg: svg(
                                media.getShapeUrl('wix:image://v1/d9aa4ba7d4cf439eae572bd0a2037a9a.svg').url,
                                'd9aa4ba7d4cf439eae572bd0a2037a9a.svg'
                            ),
                            svgLastAnimatedSelected: svg(
                                media.getShapeUrl('wix:image://v1/11062b_702fac46ae484fc083b1aebda93bf545.svg').url,
                                '11062b_702fac46ae484fc083b1aebda93bf545.svg'
                            ),
                            svgLastStaticSelected: svg(
                                media.getShapeUrl('wix:image://v1/d9aa4ba7d4cf439eae572bd0a2037a9a.svg').url,
                                'd9aa4ba7d4cf439eae572bd0a2037a9a.svg'
                            ),
                        },
                    },
                },
            },
        },
        navbar: { items: CUSTOM_MAIN_MENU.items },
        hamburgerOpenButton: {
            elementProps: {
                animatedIcon: {
                    duration: 0.2,
                    svg: svg(
                        media.getShapeUrl('wix:image://v1/11062b_4cb5ca8da52a4e1d918eda029ba01205.svg').url,
                        '11062b_4cb5ca8da52a4e1d918eda029ba01205.svg'
                    ),
                    svgCustomAnimationSelected: svg(
                        media.getShapeUrl('wix:image://v1/82fcd3_366fa2d88c2d4f00bca188880220525d.svg').url,
                        '82fcd3_366fa2d88c2d4f00bca188880220525d.svg'
                    ),
                    svgLastStaticSelected: svg(
                        media.getShapeUrl('wix:image://v1/11062b_4cb5ca8da52a4e1d918eda029ba01205.svg').url,
                        '11062b_4cb5ca8da52a4e1d918eda029ba01205.svg'
                    ),
                    svgLastAnimatedSelected: svg(
                        media.getShapeUrl('wix:image://v1/82fcd3_366fa2d88c2d4f00bca188880220525d.svg').url,
                        '82fcd3_366fa2d88c2d4f00bca188880220525d.svg'
                    ),
                    svgCustomAnimationStart: svg(
                        media.getShapeUrl('wix:image://v1/82fcd3_721d0e93e6824fe1a0ecc922c651afc4.svg').url,
                        '82fcd3_721d0e93e6824fe1a0ecc922c651afc4.svg'
                    ),
                    svgCustomAnimationEnd: svg(
                        media.getShapeUrl('wix:image://v1/82fcd3_440e71671a8d42c0b224f11e366d98c0.svg').url,
                        '82fcd3_440e71671a8d42c0b224f11e366d98c0.svg'
                    ),
                },
            },
        },
    }}
/>
